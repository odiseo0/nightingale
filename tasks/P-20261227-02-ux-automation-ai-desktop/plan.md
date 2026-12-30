# P-20261227-02-ux-automation-ai-desktop: Optimización UX, Automatizaciones, Voz Local e IA Híbrida (Desktop)

**Status:** In progress (Bloque A: Fases 1–4 aprobadas el 2026-12-30; `AI-O02` y `AI-O07` cerradas el 2026-12-30; Fases 5–6 bloqueadas hasta cerrar `AI-O03`–`AI-O06`)
**Created:** 2026-12-27  
**Updated:** 2026-12-30
**Task list:** [todo.md](todo.md)  
**Auditoría base:** [audit.md](audit.md)  
**Especificación Voz e IA:** [voice-and-ai-assistant.md](../../docs/specifications/voice-and-ai-assistant.md)  
**Related plans (sin solapamiento):**
- Espejo de API: [P-20261227-02-ux-automation-ai-api](../../../nightingale-api/tasks/P-20261227-02-ux-automation-ai-api/plan.md) (`Completed — Fases 1–3 y C01–C03 aprobados el 2026-12-30`)
- Medicina General y base transversal: [P-20261227-01-general-medicine-core-desktop](../P-20261227-01-general-medicine-core-desktop/plan.md) (`Completed`, 2026-12-29; Olas 1–3 aprobadas, SQLite `0038`–`0040`, `ClinicalConsultationWorkspace`, CIE-10 offline, `REP`/`CST`/`REF`, `arrival_status`/`DailyQueuePanel`, cierre formal con adendas `D62`, Exportación y Auditoría)
- Comunicaciones (`D46`): [P-20261218-02-communications-kapso-mailpit-desktop](../P-20261218-02-communications-kapso-mailpit-desktop/plan.md) (`Draft` — posee WhatsApp Kapso y SMTP).
- Almacenamiento Garage (`D47`): [P-20261218-03-garage-object-storage-api](../../../nightingale-api/tasks/P-20261218-03-garage-object-storage-api/plan.md) (`Draft` — prerrequisito productivo para binarios).

## Overview

Ejecutar en 6 fases ordenadas (agrupables en dos bloques operativos: **Fases 1–4 UX/Cimientos ejecutables de inmediato** y **Fases 5–6 Voz/IA habilitadas tras cerrar `AI-O03`–`AI-O06`; `AI-O02` y `AI-O07` cerradas el `2026-12-30`**) todas las mejoras detectadas en las dos pasadas de auditoría sobre `nightingale` Desktop ([audit.md](audit.md)) y materializar la arquitectura de **Voz local (`whisper.cpp`) + Agente de IA híbrido (ACP / BYOK / Ollama + Créditos OpenRouter)**:

1. **Fase 1 — Seguridad Clínica (`R17`/`D52`), Bugs Críticos y Poda Inicial (`T01`–`T05` → `C01`):** cerrar brechas de confidencialidad y pre-llenado clínico (Periodontograma `R17` alineado con el validador actual de API), corregir bugs operativos verificados y retirar código muerto evidente.
2. **Fase 2 — Cimientos Transversales (`T06`–`T11` → `C02`):** sync reactivo con wakeup del `sync_outbox` + ampliación del namespace existente `nightingale:*` (`nightingale:sync-updated`, `nightingale:outbox-changed`, `nightingale:account-changed`), `SessionAccessContext` (eliminando los 15 `setInterval` de polling y tormentas de IPC, preservando el cronómetro visual de 30 s en `DailyQueuePanel.tsx`), consulta SQLite unificada `patients_list_directory`, cambio multi-cuenta local-first, primitivos híbridos rápidos (`DatePicker`, `TimePicker`, `Combobox`, `Modal`, `ToastHost`) y atajos globales (`useKeyboardShortcuts` + `CommandPalette` ampliado).
3. **Fase 3 — Flujos Clínicos y de Agenda de Alta Velocidad (`T12`–`T18` → `C03`):** `PatientForm` único, citas modales desde Pacientes/Ficha respetando la matriz cruzada `D62` (`arrival_status`), comandos batch Rust, compositor unificado compatible con `ClinicalConsultationWorkspace` (respetando `clinicalLockStatus === "closed"` de `D62`) y vitales en lote (`R17`), Vademécum conectado en Récipes + emisión en 1 clic (`REC`/`ORD`/`REP`/`CST`/`REF`, `D60`) + Paquete de Egreso imprimible, adjuntos >47 KB sobre disco (`0041_local_blob_queue.sql`) + `reqwest` multipart + limpieza PHI, y aceleradores de Pediatría/Odontología.
4. **Fase 4 — Ergonomía Operativa, Configuración, Poda Legacy y Consumo API (`T19`–`T24` → `C04`):** rediseño de `TeamClinicalSettingsPage` y `RegistrationWizard`, `ScheduleSettingsPage` multi-día con edición, retiro de paneles legacy de `/desarrollo`, `Billing` con conversión BCV automática y cola de revisión 2 columnas, `Inventory` en lote + WhatsApp 1-clic, optimización de `Analytics`/`Vademecum` y consumo de endpoints API ya listos (`subscriptions`, `/v1/me/devices`, `periodontal-charts/compare`).
5. **Fase 5 — Voz Local Offline (`T25`–`T26` → `C05`):** `SpeechToTextPort` + `WhisperSidecarAdapter` (`tauri-plugin-shell` + `externalBin`) con captura de audio nativa en Rust (`cpal`, PCM/WAV 16 kHz mono), **VAD local** (`Silero VAD` / `earshot`, 100% offline) para filtrar silencios y transcribir incrementalmente en bloques de ~15–30 s en segundo plano, descarga *opt-in* verificada SHA-256 de pesos, dictado *push-to-talk* y flujo híbrido estilo Granola/Anarlog (apuntes rápidos + escucha incremental en `ClinicalConsultationWorkspace`) con borrado inmediato de cada segmento de audio.
6. **Fase 6 — Agente de IA Híbrido (`T27`–`T30` → `C06`):** `AiProviderPort`, servidor MCP interno seudonimizado (campos estructurados + scrubbing *best-effort* en narrativa libre), adaptadores **ACP** (`agy acp`/Gemini CLI/Claude/Codex en `cwd` sandboxed con flags solo-MCP además de denegación `fs/*`/`terminal/*`), **BYOK** (`keyring`), **Ollama**, **Créditos OpenRouter ZDR** (`ai_credits` con `"data_collection": "deny"`, `"zdr": true`, `"allow_fallbacks": false`) y **Tarjeta de Borrador Human-in-the-Loop (`A02`/`R17`/`D43`/`D62`)** integrada también en `ClinicalConsultationWorkspace` (con diagnósticos CIE-10 dictados opcionales y borradores de adenda en consultas cerradas).

## Source of Truth

- [AGENTS.md](../../AGENTS.md), [tasks/README.md](../README.md), [DESIGN.md](../../DESIGN.md), [DESIGN-RULES.md](../../DESIGN-RULES.md) y [.agents/laws-of-ux/SKILL.md](../../.agents/laws-of-ux/SKILL.md).
- [docs/master-plan.md](../../docs/master-plan.md), [docs/srs.md](../../docs/srs.md), [docs/technical-architecture.md](../../docs/technical-architecture.md) y [docs/design-master-plan.md](../../docs/design-master-plan.md).
- [docs/specifications/voice-and-ai-assistant.md](../../docs/specifications/voice-and-ai-assistant.md) y [audit.md](audit.md).
- Plan espejo API: [P-20261227-02-ux-automation-ai-api](../../../nightingale-api/tasks/P-20261227-02-ux-automation-ai-api/plan.md).

## Architecture Decisions

- **Cimientos antes que pantallas:** corregir `R17`/`D52`, eventos push Tauri (`nightingale:*`) y primitivos UI (`T01`–`T11`) antes de acelerar módulos específicos para multiplicar el ahorro de código y evitar construir sobre `setInterval` o modales rígidos.
- **Respeto estricto a fronteras entre planes:** `P-20261227-02` no reimplementa el workspace de Medicina General, CIE-10, `REP`/`CST`/`REF`, `arrival_status`/`DailyQueuePanel`, cierre con adendas (`D62`), Exportación ni `audit-events` (ya entregados en `P-20261227-01`, `Completed` el `2026-12-29`); se integra limpiamente con `ClinicalConsultationWorkspace` mediante *slots* y respeta la matriz cruzada `D62` y el bloqueo `clinicalLockStatus === "closed"`.
- **Periodontograma `R17` sin ruptura de contrato API:** `periodontogram.py` exige 6 sitios completos (`MB, B, DB, ML, L, DL`) por cada pieza presente incluida y no admite `null` en `probing_depth_mm`; por ello, en UI cada pieza inicia en estado local "no sondeada" y al guardar solo se incluyen en `teeth` las piezas efectivamente sondeadas (6 sitios) o marcadas `isMissing`.
- **Push Tauri + Wakeup de `sync_outbox`:** dado que `start_watch` permanece bloqueado en `SyncEngine::listen_once_with` (stream SSE sobre `flight.events`), el `tokio::sync::Notify` corre en una **tarea dedicada de wakeup del outbox** (o `tokio::select!`) con debounce (300–800 ms) que dispara `run_cycle(&app, CycleTrigger::Outbox)` serializado vía `flight.gate` de `SyncCoordinator`, **sin interrumpir el stream SSE vivo**. Rust reutiliza/amplía el namespace existente `nightingale:*` (`nightingale:sync-updated` en `src/shared/api/sync-events.ts`, más `nightingale:outbox-changed` y `nightingale:account-changed`), manteniendo la sincronización normal silenciosa en UI (`design-master-plan.md`). Se preservan temporizadores puramente visuales sin IPC (cronómetro de 30 s de `DailyQueuePanel.tsx`).
- **Aislamiento de Voz e IA:** audio transitorio capturado nativamente en Rust (`cpal`) fuera de SQLite/sync y borrado al instante; MCP interno sobre los 12 `ClinicalPermissions` con exclusión por defecto de `is_adolescent_confidential` (`D52`), seudonimización estructurada + scrubbing *best-effort* de narrativa libre; Cliente ACP ejecutado en `cwd` aislado denegando `fs/*`/`terminal/*` **y** configurando flags solo-MCP en cada CLI adaptador (consciente del límite del usuario del SO); OpenRouter ZDR con `provider: { "data_collection": "deny", "zdr": true, "allow_fallbacks": false }`; salida únicamente vía Tarjeta de Borrador Revisable (`A02`/`R17`/`D62`).

## Architecture Checks (`tasks/README.md` §§94–111)

- **Propietarios e interfaces públicas:**
  - Rust (`src-tauri/src/components/`): `identity` (switch local-first, wakeup `start_watch`, eventos Tauri `nightingale:*`, `/v1/me/invitations/redeem` en `T19` y `/v1/me/devices` en `T24`), `patients` (`patients_list_directory`), `clinical_records` (comandos batch y blobs en disco), `clinical_documents` (`sync_and_emit` y concatenación local PDF con `lopdf` en `T16`), `billing` (`sync_and_issue_charge`), `inventory` (`apply_movements_batch`), `account` (`update_member_permissions_bundle`), `storage` (`blobs/` + migración `0041_local_blob_queue.sql`), `subscriptions` *(nuevo en `T24`: estado comercial, cotización BCV, reportes y evidencias multipart)*, y los nuevos `voice` (`SpeechToTextPort`, `cpal`, VAD local `Silero VAD`/`earshot` y transcripción incremental) y `ai_assistant` (`AiProviderPort`, ACP Client, MCP Server).
  - React (`src/`): `components/primitives/`, `app/SessionAccessContext` + `useKeyboardShortcuts`, `features/{appointments,patients,clinical,billing,inventory,analytics,vademecum,settings,identity,sync,voice,ai}`.
- **Dependencias Rust y migraciones SQLite nuevas:**
  - `src-tauri/Cargo.toml`: `tokio` (`sync`/`time`) en `T06`, `lopdf` en `T16` (concatenación local en memoria de los PDFs oficiales ya descargados de API para el **Paquete de Egreso**, preservando QR, firmas y formato Carta oficial sin añadir carga ni endpoint extra al servidor), feature `multipart` en `reqwest` en `T17`, `cpal` + VAD local (`Silero VAD`/`earshot`) + `tauri-plugin-shell` en `T25`, y `agent-client-protocol` en `T28` (el binario `whisper-cli` entra vía `bundle.externalBin`; los pesos cuantizados se descargan *opt-in* SHA-256).
  - `src-tauri/migrations/0041_local_blob_queue.sql` (`T17`, sobre `0040_encounter_closure_addenda.sql`): cola local `pending_blob_uploads` drenada **después** de confirmar `CreateDiagnosticReport` en `sync_outbox` (evitando `404`), con `attachmentId` `UUIDv7` idempotente y limpieza de archivos PHI en `app_data_dir/blobs/` al hacer `identity_logout`, invalidar o perder acceso.
- **Capabilities Tauri 2 y sincronización contractual:** toda tarea que agregue comandos IPC nuevos (`T08`, `T09`, `T14`, `T16`, `T17`, `T19`, `T22`, `T23`, `T24`, `T25`, `T27`–`T29`) debe registrar sus permisos `allow-*` en `src-tauri/capabilities/default.json` y sus handlers en `src-tauri/src/lib.rs`, y tras cada checkpoint API (`C01`, `C02`, `C03`) se sincroniza `contracts/api-v1/` → `docs/contracts/api-v1/`.
- **SQLite local, offline y recuperación:**
  - Funcionan offline: primitivos, `patients_list_directory`, switch entre cuentas ya activadas, comandos batch locales, `PatientForm`, adjuntos en cola `blobs/` (`0041`), dictado y transcripción `whisper.cpp`, y LLM local (Ollama).
  - Permanecen online-only: emisión/sustitución de documentos, cobro/emisión inmediata en `billing`, subida binaria multipart a Garage/S3, cambio de permisos/invitaciones, ACP/BYOK nube y proxy `ai_credits`.
  - Toda intención local sobrevive reinicios en `sync_outbox`.
- **Propietario en nube y exclusiones:**
  - `nightingale-api` posee contratos `contracts/api-v1/`, PostgreSQL operativo, Garage v2 (`D47` / servicio actual), proxy OpenRouter ZDR (`ai_credits`) y validación de permisos vigentes (`D06`). Desktop no tiene credenciales SQL ni acceso directo a PostgreSQL.
- **Pruebas de fallo y recuperación relevantes:**
  - Sin red: captura clínica/batch, adjuntos en `blobs/`, `whisper.cpp` y switch local de cuenta operan sin bloqueo; `EmitDocumentModal` / `ChargesTab` conservan borradores en `sync_outbox` con mensaje claro si falla la emisión online.
  - Falla de red o timeout en `ai_credits` / ACP: el borrador dictado/transcrito se conserva intacto en pantalla sin perder el texto del médico.
- **Contratos compartidos y bloqueos selectivos:**
  - **Fases 1–4 (`C01`–`C04`)** constituyen el bloque UX/operativo ejecutable sin esperar decisiones de IA (`AI-O02`–`AI-O07`).
  - `T16`–`T17` (Desktop) requieren `API C02` (`CreateAndEmitClinicalDocument`, `report-attachments` multipart).
  - `T19`, `T22` (Desktop) requieren `API C01` (`SetMemberPermissions`, invitaciones por código) y `API C02` (`CreateAndIssuePatientCharge`).
  - `T29` (Desktop) requiere `API C03` (`ai_credits`, bloqueado hasta cerrar `AI-O02` y `AI-O07`).
  - Cada hito requiere exportar `contracts/api-v1/` desde `nightingale-api` hacia `nightingale/docs/contracts/api-v1/`.

## Dependency Order

```text
Fase 1 (T01..T05 -> C01: Seguridad R17/D52, bugs críticos, poda inicial)
  └──► Fase 2 (T06..T11 -> C02: Wakeup sync + eventos nightingale:*, SessionContext, SQLite directory, Multi-cuenta, Primitivos, Atajos)
         ├──► Fase 3 (T12..T18 -> C03: PatientForm, Citas modales D62, Batch clínico, Consulta+Vademécum+Egreso [T16-T17 <- API C02], Especialidades)
         ├──► Fase 4 (T19..T24 -> C04: Team/Registro [<- API C01], Horarios/Settings, Poda legacy, Billing [<- API C02], Inventory, Analítica/Vademécum/APIs)
         └──► Fase 5 (T25..T26 -> C05: cpal + whisper.cpp local + dictado/captura)
                └──► Fase 6 (T27..T30 -> C06: AiProviderPort + MCP, ACP solo-MCP/BYOK/Ollama, Créditos OpenRouter ZDR [T29 <- API C03], Tarjeta Borrador HITL D62)
```

## Task List

### Phase 1: Seguridad Clínica (`R17`/`D52`), Bugs Críticos y Poda Inicial
- [x] T01: Retirar `headsss` de Tamizajes (`D52`) y corregir defaults `R17` en Odontopediatría y Tamizajes
- [x] T02: Corregir `R17` en Periodontograma (solo enviar piezas sondeadas o `isMissing`), retirar `"16"` hardcodeado en Sesiones/Lab y corregir prop de error dental (`:480`)
- [x] T03: Corregir duración de hueco libre en `BookingForm`, `reviewRoute()`/hora en `SyncReviewPage`, filtro profesional en Horarios y `fieldKey` en Plantillas
- [x] T04: Reemplazar `timeZone="America/Caracas"` hardcodeado por `account.timeZone` en Inventario
- [x] T05: Podar código muerto clínico y operativo (`ClinicalEditorLegacyFields`, `ClinicalDentalSessionsAndLabPanel`, `AppointmentListPage`, `BookingSummary`, `AvailabilityPicker.tsx` tras mover `AvailabilityState` a `booking-helpers.ts`, y `MetricsTab` standalone)

### C01: Checkpoint Fase 1 — Seguridad, Bugs y Poda Inicial
- [x] `pnpm build`, `pnpm test:ui` y `cargo test --workspace --locked` pasan; regresiones `R17`/`D52` verificadas y aprobadas por el usuario

### Phase 2: Cimientos Transversales (Sync Reactivo, SQLite, Primitivos y Atajos)
- [x] T06: Agregar wakeup reactivo en tarea dedicada (`tokio::sync::Notify` sobre `SyncCoordinator::flight.gate`, sin cortar el SSE `listen_once_with`) y ampliar eventos push Tauri (`nightingale:*`)
- [x] T07: Crear `SessionAccessContext` en `AppLayout` suscrito a eventos `nightingale:*`, corregir `logout()` en `DevicesSettingsPage` y retirar los 15 `setInterval` de polling *(conservando el reloj visual de 30 s en `DailyQueuePanel.tsx`)*
- [x] T08: Implementar `patients_list_directory` en 1 consulta SQLite (búsqueda, `ageStage`, `upcoming`, responsable) y `WHERE` en getters de `patients`/`appointments`
- [x] T09: Implementar cambio multi-cuenta local-first en Rust (`identity_list_local_accounts`/`identity_switch_account`) y simplificar shell (`AppLayout` + breadcrumbs 2 niveles en las 9 subrutas de Configuración)
- [x] T10: Convertir `DatePicker` y `TimePicker` en híbridos con tecleo directo, crear `Combobox` buscable, añadir `Ctrl+Enter` y fix de foco en `Modal` y habilitar `ToastHost` sobre modales
- [x] T11: Implementar `useKeyboardShortcuts` (`Ctrl+S`, `/`, atajos de Agenda) y ampliar `CommandPalette` con acciones administrativas y CTA de registro

### C02: Checkpoint Fase 2 — Cimientos Transversales
- [x] `pnpm build`, `pnpm test:ui` y `cargo test --workspace --locked` pasan; 0 `setInterval` de polling activos (solo reloj visual 30 s en `DailyQueuePanel`), tecleo directo en fechas/horas y switch local de cuenta validados

### Phase 3: Flujos Clínicos y de Agenda de Alta Velocidad
- [x] T12: Consolidar los 3 formularios de paciente en un único `PatientForm` progresivo con LOPNNA `<18` unificado y retirar `/pacientes/nueva`
- [x] T13: Unificar apertura modal de `BookingForm`, `AppointmentDetail` y `RescheduleForm` desde Agenda/Pacientes/Ficha respetando la matriz `D62` (`arrival_status`) y filtro en vista Día
- [x] T14: Implementar comandos batch clínicos en Rust (`measurements`, `immunizations`, `diagnostic_results`), carga paralela `Promise.all` en ficha y `ClinicalInvalidateModal` único
- [x] T15: Captura en lote de signos vitales (`R17`), unificación de editores de atención/nota compatible con `ClinicalConsultationWorkspace` y `clinicalLockStatus === "closed"` (`D62`), puente explícito a récipe/orden y retiro de `UUIDv7` manual en Planes
- [x] T16: Conectar Vademécum en `ClinicalPrescriptionEditorModal`, comandos `sync_and_emit` / `CreateAndEmitClinicalDocument` (`REC`/`ORD`/`REP`/`CST`/`REF`, `D60`) y Paquete de Egreso imprimible en 1 clic (concatenación local PDF con `lopdf` en Rust) *(requiere `API C02`)*
- [x] T17: Implementar almacén local de blobs (`storage` + `0041_local_blob_queue.sql`, limpieza PHI en logout/invalidar), consumo `reqwest` multipart `report-attachments` (>47 KB, drenado tras `CreateDiagnosticReport`), tabla multi-fila en informes y extractos en `ClinicalHistoryPanel` *(requiere `API C02`)*
- [x] T18: Acelerar Especialidades: pills 1-clic en Examen Físico/Desarrollo, lote de vacunas, `sexAtBirth` en Adolescencia, barra rápida + `Realizada hoy` en Odontograma y tope AAPD en Sesiones

### C03: Checkpoint Fase 3 — Flujos Clínicos y de Agenda
- [x] `pnpm build`, `pnpm test:ui` y `cargo test --workspace --locked` pasan; flujo completo de consulta, récipe con Vademécum, paquete de egreso y adjunto >1 MB verificados y aprobados por el usuario el 2026-12-30

### Phase 4: Ergonomía Operativa, Configuración, Poda Legacy y Consumo API
- [x] T19: Rediseñar `TeamClinicalSettingsPage` con `SetMemberPermissions`, invitaciones por código canjeable y recortar `RegistrationWizard` (5 → 3 pasos) + `WelcomeWizardModal` *(requiere `API C01`)*
- [x] T20: Actualizar `ScheduleSettingsPage` (pills multi-día, edición, ocultar inactivos) y unificar `AccountSettingsPage`/`ServicesPage`/`CommunicationsSettingsPage`
- [x] T21: Retirar paneles legacy de `/desarrollo` (`CorePanel`, `SettingsPanel`, `ServicesPanel`, `SchedulingPanel`, `AgendaEditor`, `AvailabilityPanel`, `AppointmentsPanel`, `AgendaPanel`, `BookingPanel`, `AppointmentActions`) y `requestWelcomeWizard`
- [x] T22: Acelerar Facturación (`DirectPaymentModal` con conversión BCV automática y presets, `sync_and_issue_charge`, `ReviewDetailModal` 2 columnas + `Aprobar y siguiente`, `BcvRatePreviewBanner` compartido) *(requiere `API C02`)*
- [x] T23: Acelerar Inventario (`inventory_apply_movements_batch`, `-N`/merma en fila, lote inicial en alta, desbloqueo en Conteo Rápido, WhatsApp 1-clic en Reposición y catálogo unificado)
- [x] T24: Optimizar Analítica (carga lazy, presets, KPIs enlazados) y Vademécum (búsqueda paralela, recientes), y añadir capa Rust/IPC + `capabilities/default.json` + UI para consumir `subscriptions` y `/v1/me/devices` (además de `periodontal-charts/compare` ya cableado)

### C04: Checkpoint Fase 4 — Ergonomía Operativa y Poda Completa
- [x] `pnpm build`, `pnpm test:ui` y `cargo test --workspace --locked` pasan; flujos de equipo, horarios, facturación, inventario y suscripciones verificados y aprobados por el usuario el 2026-12-30

### Phase 5: Voz Local Offline (`whisper.cpp`)
- [ ] T25: Implementar `SpeechToTextPort`, captura nativa `cpal` (PCM/WAV 16 kHz mono), **VAD local** (`Silero VAD`/`earshot`, bloques de ~15–30 s transcritos incrementalmente y pausa por silencio `AI-O05`) y `WhisperSidecarAdapter` (`tauri-plugin-shell` + `externalBin`) con descarga guiada de 1 clic verificada SHA-256 **exclusivamente de pesos multilingües en español** (`ggml-small-q5_1.bin` ~190 MB / `ggml-large-v3-turbo-q5_0.bin` ~574 MB, prohibidas variantes `.en`), `-l es`, `--prompt` clínico en español y borrado inmediato de cada segmento de audio
- [ ] T26: Implementar dictado *push-to-talk* (Wispr Flow) en campos clínicos/`ClinicalConsultationWorkspace`/`Ctrl+K` y captura híbrida estilo Granola/Anarlog (apuntes rápidos + escucha incremental con VAD, indicador visible de consentimiento `AI-O04` y pausa por silencio `AI-O05`)

### C05: Checkpoint Fase 5 — Voz Local Offline
- [ ] `pnpm build`, `pnpm test:ui` y `cargo test --workspace --locked` pasan; transcripción local offline y eliminación inmediata de audio temporal verificadas

### Phase 6: Agente de IA Híbrido (ACP / BYOK / Ollama + Créditos OpenRouter ZDR)
- [ ] T27: Implementar `AiProviderPort` y servidor MCP interno con seudonimización estructurada + scrubbing *best-effort* de narrativa libre sobre los 12 `ClinicalPermissions` con exclusión `D52`
- [ ] T28: Implementar `AcpProviderAdapter` (`agy acp`/Gemini CLI/Claude/Codex en `cwd` sandboxed con flags solo-MCP y denegación `fs/*`/`terminal/*`), `ByokAdapter` (`keyring`) y `LocalLlmAdapter` (Ollama) + UI `Configuración → Inteligencia Artificial`
- [ ] T29: Implementar `OpenRouterCreditsAdapter` hacia `ai_credits` de API (ZDR estricto) con selector transparente **OpenAI / Google / DeepSeek**, panel de saldo USD/consultas y recarga USD/VES (+20% spread BCV configurable), sin cuotas de gasto por rol (`AI-O07`) *(requiere `API C03`)*
- [ ] T30: Implementar Tarjeta de Borrador Revisable Human-in-the-Loop (`A02`/`R17`/`D43`/`D62`) integrada en `ClinicalConsultationWorkspace`/`ClinicalVisitModals`/`CommandPalette` (incl. diagnósticos CIE-10 dictados opcionales y borradores de adenda en consultas cerradas)

### C06: Checkpoint Final — IA Híbrida y E2E
- [ ] `pnpm build`, `pnpm test:ui` y `cargo test --workspace --locked` pasan; verificación completa offline/online de voz, ACP, OpenRouter ZDR y aprobación final del usuario

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Regresiones al unificar formularios de paciente o editores de atención | High | Ejecutar en Fase 3 después de asegurar cimientos (`C02`), respetar `ClinicalConsultationWorkspace` y `D62` (`clinicalLockStatus === "closed"`). |
| Fragilidad de adaptadores ACP y acceso de subprocesos bajo el mismo usuario del SO | High | Desactivar herramientas nativas de archivo/shell vía flags solo-MCP en cada CLI, usar `cwd` vacío y denegar `fs/*`/`terminal/*` en cliente ACP; mantener `OpenRouterCreditsAdapter` y `ByokAdapter` como alternativas estables. |
| Envío accidental de PII en texto libre o registros confidenciales (`D52`) hacia LLMs externos | High | Exclusión por defecto de `is_adolescent_confidential`, seudonimización estructurada + scrubbing *best-effort* en narrativa libre, y `"data_collection": "deny"`, `"zdr": true`, `"allow_fallbacks": false` en OpenRouter. |
| Acumulación de PHI sin cifrar en `app_data_dir/blobs/` o fallo de ordenamiento con `sync_outbox` | High | Drenar `pending_blob_uploads` (`0041`) solo tras confirmar `CreateDiagnosticReport`, usar `attachmentId` idempotente y borrar blobs locales al hacer `identity_logout` o invalidar. |
| Consumo de recursos en equipos con poca RAM al correr `whisper.cpp` | Medium | Binario ligero empaquetado vía `externalBin`, pesos multilingües *opt-in* en español (`ggml-small-q5_1.bin` ~190 MB / `ggml-large-v3-turbo-q5_0.bin` ~574 MB, prohibidas variantes `.en`) y liberación de memoria al terminar la transcripción. |

## Open Questions

- **`AI-O01` cerrada (2026-12-27):** no habrá micro-bono único de bienvenida en Créditos IA.
- **`AI-O02` cerrada (2026-12-30):** selector transparente en Desktop solo por proveedor (**OpenAI**, **Google**, **DeepSeek**), sin exponer slugs de modelos. `nightingale-api` enruta de forma configurable `(provider_preference, task_kind)` hacia slugs fijos ZDR (`openai`: `openai/gpt-6-luna` / `openai/gpt-6-luna-pro`; `google`: `google/gemma-4-31b-it` / `google/gemini-helium`; `deepseek`: `deepseek/deepseek-v4.1-flash` / `deepseek/deepseek-v4.1-flash-1214`; sin aliases `~*-latest`; MedGemma 2 solo vía Ollama/local). Saldo 100% gastable con trazabilidad exacta (`provider_cost_micro_usd`, `billed_micro_usd`, `margin_micro_usd`), **+20% spread VES sobre BCV** (`API_AI_CREDITS_VES_SPREAD_BPS = 2000`) y **+20% margen operativo extra** (`API_AI_CREDITS_MARKUP_BPS = 2000`).
- **`AI-O07` cerrada (2026-12-30):** sin cuotas ni topes de gasto por rol; el consumo corre directamente sobre el saldo de la cuenta médica, manteniendo permisos clínicos vigentes y `D52` al armar contexto.
- **`AI-O03`–`AI-O06`:** permanecen abiertas en [docs/specifications/voice-and-ai-assistant.md](../../docs/specifications/voice-and-ai-assistant.md#6-decisiones-abiertas-ai-o01--ai-o07) y deberán cerrarse antes de iniciar las Fases 5–6 (`T25`–`T29`).
