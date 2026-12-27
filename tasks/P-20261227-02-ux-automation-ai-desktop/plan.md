# P-20261227-02-ux-automation-ai-desktop: Optimización UX, Automatizaciones, Voz Local e IA Híbrida (Desktop)

**Status:** Draft  
**Created:** 2026-12-27  
**Updated:** 2026-12-27  
**Task list:** [todo.md](todo.md)  
**Auditoría base:** [audit.md](audit.md)  
**Especificación Voz e IA:** [voice-and-ai-assistant.md](../../docs/specifications/voice-and-ai-assistant.md)  
**Related plans (sin solapamiento):**
- Espejo de API: [P-20261227-02-ux-automation-ai-api](../../../nightingale-api/tasks/P-20261227-02-ux-automation-ai-api/plan.md) (`Draft`)
- Medicina General y base transversal: [P-20261227-01-general-medicine-core-desktop](../P-20261227-01-general-medicine-core-desktop/plan.md) (`Draft` — posee `ClinicalConsultationWorkspace` GP, CIE-10, `REP`/`CST`/`REF`, `arrival_status`/Sala de espera, cierre formal con adendas, exportación portable y visor `audit-events`).
- Comunicaciones (`D46`): [P-20261218-02-communications-kapso-mailpit-desktop](../P-20261218-02-communications-kapso-mailpit-desktop/plan.md) (`Draft` — posee WhatsApp Kapso y SMTP).
- Almacenamiento Garage (`D47`): [P-20261218-03-garage-object-storage-api](../../../nightingale-api/tasks/P-20261218-03-garage-object-storage-api/plan.md) (`Draft` — prerrequisito productivo para binarios).

## Overview

Ejecutar en 6 fases ordenadas todas las mejoras detectadas en las dos pasadas de auditoría sobre `nightingale` Desktop ([audit.md](audit.md)) y materializar la arquitectura de **Voz local (`whisper.cpp`) + Agente de IA híbrido (ACP / BYOK / Ollama + Créditos OpenRouter)**:

1. **Fase 1 — Seguridad Clínica (`R17`/`D52`), Bugs Críticos y Poda Inicial (`T01`–`T05` → `C01`):** cerrar brechas de confidencialidad y pre-llenado clínico, corregir bugs operativos verificados y retirar código muerto evidente.
2. **Fase 2 — Cimientos Transversales (`T06`–`T11` → `C02`):** sync reactivo con wakeup del `sync_outbox` + eventos push Tauri (`app.emit`/`listen`), `SessionAccessContext` (eliminando 15 `setInterval` y tormentas de IPC), consulta SQLite unificada `patients_list_directory`, cambio multi-cuenta local-first, primitivos híbridos rápidos (`DatePicker`, `TimePicker`, `Combobox`, `Modal`, `ToastHost`) y atajos globales (`useKeyboardShortcuts` + `CommandPalette` ampliado).
3. **Fase 3 — Flujos Clínicos y de Agenda de Alta Velocidad (`T12`–`T18` → `C03`):** `PatientForm` único, citas modales desde Pacientes/Ficha, comandos batch Rust, compositor unificado de Atención con vitales en lote (`R17`), Vademécum conectado en Récipes + Paquete de Egreso imprimible en 1 clic, adjuntos >47 KB sobre disco + multipart, y aceleradores de Pediatría/Odontología.
4. **Fase 4 — Ergonomía Operativa, Configuración, Poda Legacy y Consumo API (`T19`–`T24` → `C04`):** rediseño de `TeamClinicalSettingsPage` y `RegistrationWizard`, `ScheduleSettingsPage` multi-día con edición, retiro de paneles legacy de `/desarrollo`, `Billing` con conversión BCV automática y cola de revisión 2 columnas, `Inventory` en lote + WhatsApp 1-clic, optimización de `Analytics`/`Vademecum` y consumo de endpoints API ya listos (`subscriptions`, `/v1/me/devices`, `periodontal-charts/compare`).
5. **Fase 5 — Voz Local Offline (`T25`–`T26` → `C05`):** `SpeechToTextPort` + `WhisperSidecarAdapter`, descarga *opt-in* verificada SHA-256, dictado *push-to-talk* y captura de consulta con borrado inmediato del audio.
6. **Fase 6 — Agente de IA Híbrido (`T27`–`T30` → `C06`):** `AiProviderPort`, servidor MCP interno seudonimizado, adaptadores **ACP** (`agy acp`/Gemini CLI/Claude/Codex en `cwd` sandboxed), **BYOK** (`keyring`), **Ollama**, **Créditos OpenRouter ZDR** (`ai_credits`) y **Tarjeta de Borrador Human-in-the-Loop (`A02`/`R17`/`D43`)**.

## Source of Truth

- [AGENTS.md](../../AGENTS.md), [tasks/README.md](../README.md), [DESIGN.md](../../DESIGN.md), [DESIGN-RULES.md](../../DESIGN-RULES.md) y [.agents/laws-of-ux/SKILL.md](../../.agents/laws-of-ux/SKILL.md).
- [docs/master-plan.md](../../docs/master-plan.md), [docs/srs.md](../../docs/srs.md), [docs/technical-architecture.md](../../docs/technical-architecture.md) y [docs/design-master-plan.md](../../docs/design-master-plan.md).
- [docs/specifications/voice-and-ai-assistant.md](../../docs/specifications/voice-and-ai-assistant.md) y [audit.md](audit.md).
- Plan espejo API: [P-20261227-02-ux-automation-ai-api](../../../nightingale-api/tasks/P-20261227-02-ux-automation-ai-api/plan.md).

## Architecture Decisions

- **Cimientos antes que pantallas:** corregir `R17`/`D52`, eventos push Tauri y primitivos UI (`T01`–`T11`) antes de acelerar módulos específicos para multiplicar el ahorro de código y evitar construir sobre `setInterval` o modales rígidos.
- **Respeto estricto a fronteras entre planes:** `P-20261227-02` no reimplementa el workspace específico de Medicina General, CIE-10, `REP`/`CST`/`REF`, `arrival_status` ni `audit-events` (propiedad de `P-20261227-01`); sus mejoras en `ClinicalEncounterModal` / `ClinicalEditorPage` / `ClinicalRecordPage` se mantienen compatibles mediante *slots* extensibles.
- **Push Tauri + Wakeup de `sync_outbox`:** toda mutación local despierta `start_watch` con debounce (300–800 ms) y Rust emite eventos tipados `nightingale://*`, manteniendo la sincronización normal silenciosa en UI (`design-master-plan.md`).
- **Aislamiento de Voz e IA:** audio transitorio fuera de SQLite/sync; MCP interno seudonimizado sobre los 12 `ClinicalPermissions` con exclusión por defecto de `is_adolescent_confidential` (`D52`); Cliente ACP bloqueando filesystem/shell; salida únicamente vía Tarjeta de Borrador Revisable (`A02`/`R17`).

## Architecture Checks (`tasks/README.md` §§94–111)

- **Propietarios e interfaces públicas:**
  - Rust (`src-tauri/src/components/`): `identity` (switch local-first, wakeup `start_watch`, eventos Tauri), `patients` (`patients_list_directory`), `clinical_records` (comandos batch y blobs en disco), `clinical_documents` (`sync_and_emit`), `billing` (`sync_and_issue_charge`), `inventory` (`apply_movements_batch`), `account` (`update_member_permissions_bundle`), `storage` (`blobs/`), y los nuevos `voice` (`SpeechToTextPort`) y `ai_assistant` (`AiProviderPort`, ACP Client, MCP Server).
  - React (`src/`): `components/primitives/`, `app/SessionAccessContext` + `useKeyboardShortcuts`, `features/{appointments,patients,clinical,billing,inventory,analytics,vademecum,settings,identity,sync,voice,ai}`.
- **SQLite local, offline y recuperación:**
  - Funcionan offline: primitivos, `patients_list_directory`, switch entre cuentas ya activadas, comandos batch locales, `PatientForm`, adjuntos en cola `blobs/`, dictado y transcripción `whisper.cpp`, y LLM local (Ollama).
  - Permanecen online-only: emisión/sustitución de documentos, cobro/emisión inmediata en `billing`, subida binaria multipart a Garage, cambio de permisos/invitaciones, ACP/BYOK nube y proxy `ai_credits`.
  - Toda intención local sobrevive reinicios en `sync_outbox`.
- **Propietario en nube y exclusiones:**
  - `nightingale-api` posee contratos `contracts/api-v1/`, PostgreSQL operativo, Garage v2 (`D47`), proxy OpenRouter ZDR (`ai_credits`) y validación de permisos vigentes (`D06`). Desktop no tiene credenciales SQL ni acceso directo a PostgreSQL.
- **Pruebas de fallo y recuperación relevantes:**
  - Sin red: captura clínica/batch, adjuntos en `blobs/`, `whisper.cpp` y switch local de cuenta operan sin bloqueo; `EmitDocumentModal` / `ChargesTab` conservan borradores en `sync_outbox` con mensaje claro si falla la emisión online.
  - Falla de red o timeout en `ai_credits` / ACP: el borrador dictado/transcrito se conserva intacto en pantalla sin perder el texto del médico.
- **Contratos compartidos antes de paralelo:**
  - `T16`–`T17` (Desktop) requieren `API C02` (`CreateAndEmitClinicalDocument`, `report-attachments` multipart).
  - `T19`, `T22` (Desktop) requieren `API C01` (`SetMemberPermissions`, invitaciones por código) y `API C02` (`CreateAndIssuePatientCharge`).
  - `T29` (Desktop) requiere `API C03` (`ai_credits`).
  - Cada hito requiere exportar `contracts/api-v1/` desde `nightingale-api` hacia `nightingale/docs/contracts/api-v1/`.

## Dependency Order

```text
Fase 1 (T01..T05 -> C01: Seguridad R17/D52, bugs críticos, poda inicial)
  └──► Fase 2 (T06..T11 -> C02: Wakeup sync + eventos Tauri, SessionContext, SQLite directory, Multi-cuenta, Primitivos, Atajos)
         ├──► Fase 3 (T12..T18 -> C03: PatientForm, Citas modales, Batch clínico, Atención+Vademécum+Egreso [T16-T17 <- API C02], Especialidades)
         ├──► Fase 4 (T19..T24 -> C04: Team/Registro [<- API C01], Horarios/Settings, Poda legacy, Billing [<- API C02], Inventory, Analítica/Vademécum/APIs)
         └──► Fase 5 (T25..T26 -> C05: whisper.cpp local + dictado/captura)
                └──► Fase 6 (T27..T30 -> C06: AiProviderPort + MCP, ACP/BYOK/Ollama, Créditos OpenRouter [T29 <- API C03], Tarjeta Borrador HITL)
```

## Task List

### Phase 1: Seguridad Clínica (`R17`/`D52`), Bugs Críticos y Poda Inicial
- [ ] T01: Retirar `headsss` de Tamizajes (`D52`) y corregir defaults `R17` en Odontopediatría y Tamizajes
- [ ] T02: Corregir `R17` en Periodontograma, retirar `"16"` hardcodeado en Sesiones/Lab y corregir prop de error dental
- [ ] T03: Corregir duración de hueco libre en `BookingForm`, `reviewRoute()`/hora en `SyncReviewPage`, filtro profesional en Horarios y `fieldKey` en Plantillas
- [ ] T04: Reemplazar `timeZone="America/Caracas"` hardcodeado por `account.timeZone` en Inventario
- [ ] T05: Podar código muerto clínico y operativo (`ClinicalEditorLegacyFields`, `ClinicalDentalSessionsAndLabPanel`, `AppointmentListPage`, `BookingSummary`, `AvailabilityPicker` JSX y `MetricsTab` standalone)

### C01: Checkpoint Fase 1 — Seguridad, Bugs y Poda Inicial
- [ ] `pnpm build`, `pnpm test:ui` y `cargo test --workspace --locked` pasan; regresiones `R17`/`D52` verificadas y aprobadas por el usuario

### Phase 2: Cimientos Transversales (Sync Reactivo, SQLite, Primitivos y Atajos)
- [ ] T06: Agregar wakeup reactivo de `start_watch` ante escrituras en `sync_outbox` y emitir eventos push Tauri (`nightingale://*`)
- [ ] T07: Crear `SessionAccessContext` en `AppLayout` suscrito a eventos Tauri, corregir `logout()` en `DevicesSettingsPage` y retirar `setInterval` de polling
- [ ] T08: Implementar `patients_list_directory` en 1 consulta SQLite (búsqueda, `ageStage`, `upcoming`, responsable) y `WHERE` en getters de `patients`/`appointments`
- [ ] T09: Implementar cambio multi-cuenta local-first en Rust (`identity_list_local_accounts`/`identity_switch_account`) y simplificar shell (`AppLayout` + breadcrumbs 2 niveles)
- [ ] T10: Convertir `DatePicker` y `TimePicker` en híbridos con tecleo directo, crear `Combobox` buscable, añadir `Ctrl+Enter` y fix de foco en `Modal` y habilitar `ToastHost` sobre modales
- [ ] T11: Implementar `useKeyboardShortcuts` (`Ctrl+S`, `/`, atajos de Agenda) y ampliar `CommandPalette` con acciones administrativas y CTA de registro

### C02: Checkpoint Fase 2 — Cimientos Transversales
- [ ] `pnpm build`, `pnpm test:ui` y `cargo test --workspace --locked` pasan; 0 `setInterval` de polling activos, tecleo directo en fechas/horas y switch local de cuenta validados

### Phase 3: Flujos Clínicos y de Agenda de Alta Velocidad
- [ ] T12: Consolidar los 3 formularios de paciente en un único `PatientForm` progresivo con LOPNNA `<18` unificado y retirar `/pacientes/nueva`
- [ ] T13: Unificar apertura modal de `BookingForm`, `AppointmentDetail` y `RescheduleForm` desde Agenda/Pacientes/Ficha con acciones rápidas y filtro en vista Día
- [ ] T14: Implementar comandos batch clínicos en Rust (`measurements`, `immunizations`, `diagnostic_results`), carga paralela `Promise.all` en ficha y `ClinicalInvalidateModal` único
- [ ] T15: Captura en lote de signos vitales (`R17`), unificación de editores de atención/nota (compatible con `P-20261227-01`), puente explícito a récipe/orden y retiro de `UUIDv7` manual en Planes
- [ ] T16: Conectar Vademécum en `ClinicalPrescriptionEditorModal`, comandos `sync_and_emit` / `CreateAndEmitClinicalDocument` y Paquete de Egreso imprimible en 1 clic *(requiere `API C02`)*
- [ ] T17: Implementar almacén local de blobs en disco (`storage`), consumo multipart `report-attachments` (>47 KB), tabla multi-fila en creación de informes y extractos en `ClinicalHistoryPanel` *(requiere `API C02`)*
- [ ] T18: Acelerar Especialidades: pills 1-clic en Examen Físico/Desarrollo, lote de vacunas, `sexAtBirth` en Adolescencia, barra rápida + `Realizada hoy` en Odontograma y tope AAPD en Sesiones

### C03: Checkpoint Fase 3 — Flujos Clínicos y de Agenda
- [ ] `pnpm build`, `pnpm test:ui` y `cargo test --workspace --locked` pasan; flujo completo de consulta, récipe con Vademécum, paquete de egreso y adjunto >1 MB verificados

### Phase 4: Ergonomía Operativa, Configuración, Poda Legacy y Consumo API
- [ ] T19: Rediseñar `TeamClinicalSettingsPage` con `SetMemberPermissions`, invitaciones por código canjeable y recortar `RegistrationWizard` (5 → 3 pasos) + `WelcomeWizardModal` *(requiere `API C01`)*
- [ ] T20: Actualizar `ScheduleSettingsPage` (pills multi-día, edición, ocultar inactivos) y unificar `AccountSettingsPage`/`ServicesPage`/`CommunicationsSettingsPage`
- [ ] T21: Retirar paneles legacy de `/desarrollo` (`CorePanel`, `SettingsPanel`, `ServicesPanel`, `SchedulingPanel`, `AgendaEditor`, `AvailabilityPanel`, `AppointmentsPanel`, `AgendaPanel`, `BookingPanel`, `AppointmentActions`) y `requestWelcomeWizard`
- [ ] T22: Acelerar Facturación (`DirectPaymentModal` con conversión BCV automática y presets, `sync_and_issue_charge`, `ReviewDetailModal` 2 columnas + `Aprobar y siguiente`, `BcvRatePreviewBanner` compartido) *(requiere `API C02`)*
- [ ] T23: Acelerar Inventario (`inventory_apply_movements_batch`, `-N`/merma en fila, lote inicial en alta, desbloqueo en Conteo Rápido, WhatsApp 1-clic en Reposición y catálogo unificado)
- [ ] T24: Optimizar Analítica (carga lazy, presets, KPIs enlazados) y Vademécum (búsqueda paralela, recientes), y consumir endpoints API listos (`subscriptions`, `/v1/me/devices`, `periodontal-charts/compare`)

### C04: Checkpoint Fase 4 — Ergonomía Operativa y Poda Completa
- [ ] `pnpm build`, `pnpm test:ui` y `cargo test --workspace --locked` pasan; flujos de equipo, horarios, facturación, inventario y suscripciones verificados

### Phase 5: Voz Local Offline (`whisper.cpp`)
- [ ] T25: Implementar `SpeechToTextPort` + `WhisperSidecarAdapter` en Rust con descarga *opt-in* verificada SHA-256 y borrado inmediato de audio
- [ ] T26: Implementar dictado *push-to-talk* (Wispr Flow) en campos clínicos/`Ctrl+K` y captura de consulta con indicador visible de consentimiento

### C05: Checkpoint Fase 5 — Voz Local Offline
- [ ] `pnpm build`, `pnpm test:ui` y `cargo test --workspace --locked` pasan; transcripción local offline y eliminación inmediata de audio temporal verificadas

### Phase 6: Agente de IA Híbrido (ACP / BYOK / Ollama + Créditos OpenRouter)
- [ ] T27: Implementar `AiProviderPort` y servidor MCP interno seudonimizado sobre los 12 `ClinicalPermissions` con exclusión `D52`
- [ ] T28: Implementar `AcpProviderAdapter` (`agy acp`/Gemini CLI/Claude/Codex en `cwd` sandboxed), `ByokAdapter` (`keyring`) y `LocalLlmAdapter` (Ollama) + UI `Configuración → Inteligencia Artificial`
- [ ] T29: Implementar `OpenRouterCreditsAdapter` hacia `ai_credits` de API con panel de saldo USD/consultas, perfiles (*Rápido*/*Profundo*) y recarga USD/VES BCV *(requiere `API C03`)*
- [ ] T30: Implementar Tarjeta de Borrador Revisable Human-in-the-Loop (`A02`/`R17`/`D43`) para notas estilo Granola, briefing pre-consulta y comandos en lenguaje natural

### C06: Checkpoint Final — IA Híbrida y E2E
- [ ] `pnpm build`, `pnpm test:ui` y `cargo test --workspace --locked` pasan; verificación completa offline/online de voz, ACP, OpenRouter ZDR y aprobación final del usuario

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Regresiones al unificar formularios de paciente o editores de atención | High | Ejecutar en Fase 3 después de asegurar cimientos (`C02`) y respetar *slots* de `P-20261227-01` sin mezclar alcances. |
| Fragilidad de adaptadores ACP ante cambios de CLIs externos (`agy acp`, Claude, Codex) | Medium | Encapsular tras `AcpProviderAdapter` con sandbox estricto y mantener `OpenRouterCreditsAdapter` + `ByokAdapter` como alternativas estables. |
| Envío accidental de PII o registros confidenciales (`D52`) hacia LLMs externos | High | Seudonimización obligatoria en el servidor MCP / Rust, exclusión por defecto de `is_adolescent_confidential`, y `data_collection: "deny"` en OpenRouter. |
| Consumo de recursos en equipos con poca RAM al correr `whisper.cpp` | Medium | Descarga *opt-in*, modelo ligero `small-q5` (~190 MB) por defecto y liberación de memoria al terminar la transcripción. |

## Open Questions

- **`AI-O01` cerrada (2026-12-27):** no habrá micro-bono único de bienvenida en Créditos IA.
- **`AI-O02` parcialmente cerrada (2026-12-27):** lista inicial curada ZDR fijada en modelos rápidos y de bajo coste (`Helium`, `Hydrogen`, `Gemini Flash`, `Sonnet`, `Luna 6`); permanece abierto únicamente el margen operativo transparente sobre OpenRouter antes de `T29`.
- **`AI-O03`–`AI-O06`:** permanecen abiertas en [docs/specifications/voice-and-ai-assistant.md](../../docs/specifications/voice-and-ai-assistant.md#6-decisiones-abiertas-ai-o01--ai-o06) y deberán cerrarse antes de iniciar la Fase 6 (`T28`–`T29`).
