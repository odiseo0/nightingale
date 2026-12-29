# Auditoría Integral UX, Automatización, Arquitectura Desktop/API e IA — Nightingale

**Fecha de corte original:** 2026-12-27 · **Revisado y realineado post-`P-20261227-01`:** 2026-12-29  
**Alcance auditado:** Repositorios `nightingale` (35+ rutas React, 9 subrutas de Configuración, ~120 vistas/modales, núcleo Rust/SQLite en `src-tauri/src/`) y `nightingale-api` (20 componentes hexagonales FastAPI/PostgreSQL, `alembic head 20261229_01_performance_indexes.py`).  
**Planes asociados:** [P-20261227-02-ux-automation-ai-desktop](plan.md) · [P-20261227-02-ux-automation-ai-api](../../../nightingale-api/tasks/P-20261227-02-ux-automation-ai-api/plan.md) · [Especificación de Voz e IA](../../docs/specifications/voice-and-ai-assistant.md)

---

## 0. Fronteras con Otros Planes Vigentes

Este documento y su plan no duplican ni invaden el alcance de los planes hermanos:
- **[P-20261227-01-general-medicine-core-desktop](../P-20261227-01-general-medicine-core-desktop/plan.md)** (**`Completed`**, 2026-12-29; API `2026-12-28`, `D59`–`D62`): ya entregó `ClinicalConsultationWorkspace` en ruta dedicada, catálogo CIE-10 offline, documentos `REP`/`CST`/`REF`, `arrival_status`/`DailyQueuePanel` (con reloj visual de 30 s sin IPC), evento push `nightingale:sync-updated`, cierre formal con adendas (`D62`), Exportación portable y visor de `audit-events`. `P-20261227-02` se integra con esos artefactos sin reimplementarlos.
- **[P-20261218-02-communications-kapso-mailpit-desktop](../P-20261218-02-communications-kapso-mailpit-desktop/plan.md)** (`Draft`): posee la UI de comunicaciones `D46` (Kapso WhatsApp + SMTP).
- **[P-20261218-03-garage-object-storage-api](../../../nightingale-api/tasks/P-20261218-03-garage-object-storage-api/plan.md)** (`Draft`): prerrequisito productivo para almacenamiento binario Garage v2 (`D47`).

---

## 1. Hallazgos Críticos: Bugs Silenciosos y Riesgos de Invariantes (`R17` / `D52`)

| Severidad | Ubicación exacta | Problema verificado en código | Corrección requerida |
|---|---|---|---|
| **Alta (`D52`)** | `src/features/clinical/ClinicalPediatricDevelopmentPanel.tsx` / `pediatric-helpers.ts` | `SCREENING_INSTRUMENTS` incluye `headsss` en Tamizajes **sin protección LOPNNA (`isConfidential`)**, duplicando `ClinicalPediatricAdolescentPanel` y exponiendo datos sensibles a asistentes. | Retirar `headsss` de Tamizajes y redirigir hacia `ClinicalPediatricAdolescentPanel` (`D52`). |
| **Alta (`R17`)** | `src/features/clinical/ClinicalPeriodontogramPanel.tsx` | `createEmptySites()` pre-llena los 192 sitios con `probingDepthMm = 2` y `gingivalMarginMm = 0`. Si se sondea solo 1 cuadrante y se guarda, persiste 144 sitios no examinados como normales. **Restricción API:** `periodontogram.py` (`validate_tooth_sites`) exige 6 sitios completos por pieza presente incluida y no admite `null` en `probing_depth_mm`. | Mantener estado local "no sondeada" en UI (sin `2 mm`) y enviar en `teeth` únicamente las piezas efectivamente sondeadas (6 sitios completos) o marcadas `isMissing = true`, sugiriendo `missing`/`implant` desde Odontograma. |
| **Alta (`R17`)** | `src/features/clinical/ClinicalPediatricDentistryPanel.tsx` / `ClinicalPediatricDevelopmentPanel.tsx` | Odontopediatría pre-marca `hygieneGuidance = true`, `dietCounseling = true`, `"6_12y"` y `"mixed"` sin usar `birthDate`. Tamizajes pre-selecciona `riskBand = "low"` por defecto. | Iniciar `hygieneGuidance`/`dietCounseling` en `false`, derivar banda etaria desde `birthDate` y dejar `riskBand` sin preselección obligatoria. |
| **Alta (Clínico)** | `src/features/clinical/ClinicalDentalSessionsPanel.tsx` / `ClinicalDentalLabPanel.tsx` | `teethInput` arranca hardcodeado en `"16"`, con riesgo de registrar la pieza 16 por omisión. | Iniciar `teethInput` vacío y ofrecer chips con las piezas activas del odontograma. |
| **Alta (Agenda)** | `src/features/appointments/BookingForm.tsx` | Al reservar desde un hueco libre (`09:00–13:00`), `endClock` conserva el fin de todo el hueco (`13:00` = 4 h) en lugar de `inicio + duración del servicio`. | Calcular `endClock = computeEndClock(start, offer.effectiveDurationMinutes)` acotado al hueco. |
| **Alta (Permisos)** | `src/features/settings/TeamClinicalSettingsPage.tsx` + `accounts_api.py` | Falta `GET .../clinical-document-permissions` en API (siempre muestra `none/none`), y guardar permisos clínicos/documentos/inventario no propaga `membershipVersion`, provocando `VERSION_CONFLICT`. | Unificar `GET .../permissions` y `SetMemberPermissions` en API + panel unificado en Desktop. |
| **Media (UX)** | `src/features/settings/ClinicalTemplateSettingsPage.tsx` | `fieldKey` se congela en el primer carácter de la etiqueta (`"d"` en lugar de `"diagnostico_inicial"`). | Derivar `fieldKey` dinámicamente hasta que la versión sea publicada. |
| **Media (UX)** | `src/features/patients/PatientsPage.tsx` | Filtro `"Con cita próxima"` filtra en cliente sobre página de 8 pacientes, devolviendo pantallas vacías falsas; filtro `ageStage` descarga hasta 10.000 filas. | Mover búsqueda, `ageStage` y `upcoming` a 1 consulta SQLite (`patients_list_directory`). |
| **Media (UX)** | `SyncReviewPage.tsx` / `ScheduleSettingsPage.tsx` / `DevicesSettingsPage.tsx` / `inventory/*` | `reviewRoute()` devuelve `null` para entidades clínicas (incluidas las de `P-20261227-01`), horarios y servicios; filtro multi-profesional en Horarios no filtra tablas; `logout()` en Dispositivos no llama `refreshCore()`; 4 pantallas de Inventario hardcodean `timeZone="America/Caracas"`. | Completar `reviewRoute()` en `src/features/sync/presentation.ts`, filtrar por `professionalId`, llamar `authGate.refreshCore()` y usar `account.timeZone`. |
| **Baja** | `src/features/clinical/ClinicalRecordSectionView.tsx:480` | `ClinicalDentalSection` recibe `sectionErrors.specialtyTemplates` en lugar del error propio de `dental`. | Pasar `sectionErrors.dental ?? null`. |

---

## 2. Pasada 1 · Auditoría Pantalla por Pantalla (35+ Rutas)

### 2.1 Shell, Acceso, Onboarding, Por Revisar y Diagnóstico
- **Shell (`src/app/AppLayout.tsx`, `src/app/navigation.ts`):** 10 ítems en sidebar con `/acceso` fijo incluso autenticado; sin botón `+ Crear` en desktop; breadcrumb plano `"Configuración"` en las **9 subrutas** (`cuenta`, `servicios`, `horarios`, `comunicaciones`, `permisos-clinicos`, `dispositivos`, `plantillas`, `exportacion`, `auditoria`); 4–5 IPCs re-ejecutados en cada cambio de ruta.
- **Búsqueda (`src/features/search/CommandPalette.tsx`):** solo busca pacientes (con N+1 IPCs por contacto responsable), sin acciones rápidas ni CTA directo de registro ante 0 resultados.
- **Acceso (`src/features/identity/AccessPage.tsx`) y Registro (`src/features/identity/RegistrationWizard.tsx`):** `AccessPage` borra `password` antes de validar, no auto-envía MFA al 6.º dígito y no permite cambiar de cuenta activa; `RegistrationWizard` exige 5 pasos / 19 campos (con `StepSummary` ceremonial) y borra contraseñas en error; `AssistantInvitationsStep` exige copiar UUID crudo.
- **Onboarding (`src/features/onboarding/*`):** `WelcomeWizardModal` tiene 2 pasos de texto pasivo, duplica el checklist de `AccessPage` y conserva `requestWelcomeWizard` muerto.
- **Por Revisar (`SyncReviewPage.tsx`) y Diagnóstico (`DiagnosticsPage.tsx`):** entidades clínicas (incluidas las nuevas `clinical_encounter_addendum`, `encounter_diagnosis` y `general_physical_exam`), horarios y servicios sin ruta mapeada en `reviewRoute()`; hora de inicio duplicada; título `"Diagnóstico de desarrollo"` en producción y sin botón `"Copiar informe"`.

### 2.2 Agenda, Citas y Pacientes
- **Agenda (`AgendaPage.tsx`, `DailyTimeline.tsx`, `WeekPage.tsx`, `MonthPage.tsx`):** `statusFilter` oculto en vista Día; `"Ir a una fecha"` abre modal (4 clics); sin acciones rápidas 1-clic en fila; `WeekPage` sin auto-scroll a hora actual ni refresco; `MonthPage` sin botón `+` en celdas.
- **Detalle, Reserva y Reprogramación (`AppointmentDetail.tsx`, `LifecycleActions.tsx`, `BookingForm.tsx`, `RescheduleForm.tsx`, `ConflictReviewModal.tsx`):** hasta 9 IPCs por clic en cita; `Reprogramar` y acciones de avance ocultas en `Más acciones` (al promoverlas debe respetarse la matriz cruzada `D62`: `CompleteAppointment` prohibido desde `arrival_status = 'waiting'`); `BookingForm` con solo 6 horas muestreadas y sin salida si falta responsable; `RescheduleForm` muestra `TimePicker` inerte deshabilitado; `ConflictReviewModal` encadena 3 modales sin explicar causa.
- **Pacientes (`PatientsPage.tsx`, `PatientRecordPage.tsx`, y 3 formularios de alta):** 3.391 líneas en 3 formularios divergentes (`PatientRegistrationWizardModal`, `PatientEditorPage` creación, `src/features/appointments/InlinePatientRegisterForm.tsx`) con inconsistencias LOPNNA `<18`; ruta muerta `/pacientes/nueva`; clics en citas dentro de la ficha expulsan a `/agenda`; parpadeo antes de redirigir `/paciente/:id` → `/clinica`.

### 2.3 Historia Clínica Core y Documentos
- **Shell clínico (`ClinicalRecordPage.tsx`, `ClinicalOverviewPanel.tsx`, `ClinicalRecordHeader.tsx`):** 3 niveles de navegación; `loadClinicalRecord()` ejecuta **14 `await` secuenciales** y los repite tras cada mutación; `Overview` repite Sexo/Edad de cabecera y alergias de `ClinicalSafetyStrip`.
- **Perfil, Riesgos, Antecedentes y Vacunas (`ClinicalProfileSection.tsx`, `ClinicalRiskModals.tsx`, `ClinicalBackgroundModals.tsx`):** wizard perinatal de 3 pasos/16 campos en adultos; captura 1-por-1 con `sourceType = "unknown"` por defecto; 5 modales duplicados de anulación por error.
- **Atenciones, Notas y Mediciones (`ClinicalEditorPage.tsx`, `ClinicalVisitModals.tsx`, `ClinicalMeasurementsSection.tsx`):** doble editor divergente (`ClinicalEncounterModal` vs `ClinicalEditorPage`); signos vitales 1-por-1 en modal (~25–35 clics); `ClinicalMeasurementsSection` arranca siempre en `"blood_pressure"`; `Profesional` y `ICE/SOCRATES` siempre abiertos; `ClinicalEditorLegacyFields.tsx` (359 líneas) 100% muerto.
- **Medicación y Planes (`ClinicalMedicationsSection.tsx`, `ClinicalCarePlansSection.tsx`, `CarePlanCoreModals.tsx`):** medicación partida en 3 silos; añadir indicación exige 9 clics y 3 modales (`chooseVisitOpen`); Planes de cuidados usa 8 modales y expone input manual de **`UUIDv7`** para alternativas Plan A/B/C.
- **Informes, Documentos e Historial (`ClinicalDiagnosticReportsSection.tsx`, `ClinicalDocumentsSection.tsx`, `ClinicalPrescriptionEditorModal.tsx`, `ClinicalHistoryPanel.tsx`):** `ClinicalVademecumMedicationField` no conectado en `ClinicalPrescriptionEditorModal`; `EmitDocumentModal` bloquea borradores nuevos sin `"Sincronizar y emitir"`; `SupersedeDocumentModal` en 6 pasos; informes sin tabla multi-fila en creación; historial sin extractos clínicos y con botón manual `Aplicar filtros`.

### 2.4 Especialidades Clínicas
- **Pediatría (`ClinicalPediatricSection.tsx`, `ClinicalPediatricVisitModal.tsx`, `ClinicalPediatricPhysicalExamPanel.tsx`, `ClinicalImmunizationSchedulePanel.tsx`, `ClinicalPediatricAdolescentPanel.tsx`, `ClinicalGrowthPanel.tsx`):** 3 formularios divergentes de consulta pediátrica; Niño Sano partido en 5 sub-pestañas y 5 modales; Examen Físico con 15 `<Select>` (~30 clics); VPCD fuera del modal de Desarrollo; Vacunas 1-por-1 (~28 clics por 4 dosis); Adolescencia muestra campos incompatibles con `sexAtBirth`; `ClinicalGrowthPanel` abre 3 modales distintos para Peso/Talla/PC; calculadora ponderal no propaga peso.
- **Odontología y Plantillas (`ClinicalDentalSection.tsx`, `ClinicalPeriodontogramPanel.tsx`, `ClinicalDentalSessionsPanel.tsx`, `ClinicalSpecialtySection.tsx`):** Odontograma toma ~56 clics para 8 hallazgos; actuaciones nuevas obligan a 2 modales para marcar `Realizada hoy`; Periodontograma con 960 controles y sin copiar anterior; tope AAPD desconectado de `Sesiones técnicas`; `SpecialtyRecordEditorModal` sin `<textarea>` ni `options`.

### 2.5 Facturación, Inventario, Analítica, Vademécum y Configuración
- **Facturación (`BillingPage.tsx`, `ChargesTab.tsx`, `DirectPaymentModal.tsx`, `ReviewDetailModal.tsx`, `BillingGrantModal.tsx`):** cobro en 6–7 clics; `DirectPaymentModal` no convierte el saldo USD a VES al cambiar moneda; `#dp-method` texto libre y `#dp-note` obligatorio vacío; `ReviewDetailModal` coloca el comprobante al final debajo del formulario y cierra tras cada revisión; `BillingGrantModal` muestra secreto crudo + 4 checkboxes.
- **Inventario (`InventoryPage.tsx`, `InventoryItemModal.tsx`, `InventoryCycleCountPage.tsx`, `InventoryRestockPage.tsx`, `InventoryWasteModal.tsx`, `InventoryReceiveOrderModal.tsx`):** consumo limitado a `-1` con 4 IPCs por clic; caducables obligan alta en stock 0; Conteo Rápido bloquea todo si un caducable tiene `delta > 0` y carece de `useBlocker`; Reposición requiere 3 pasos sin abrir `wa.me`; Merma inaccesible desde tablero; moneda repetida por cada renglón al recibir pedido.
- **Analítica y Vademécum (`AnalyticsPage.tsx`, `VademecumPage.tsx`, `VademecumMonographPage.tsx`):** Analítica descarga las 6 fuentes en cada cambio de fecha (tope 1.000) con KPIs no clickeables; Vademécum busca en 2 silos separados sin recientes ni enlace directo producto → monografía, y colapsa toda la posología (>1 esquema).
- **Configuración (9 subpantallas):** `TeamClinicalSettingsPage` es el mayor cuello de botella (5 bloques, 20 `<Select>`, 4 guardados con conflicto de versión e inputs de UUID/Versión); `ScheduleSettingsPage` obliga a 1 día por modal (sin `Editar` pese a existir en API); `CommunicationsSettingsPage` dedica pantalla entera a 2 checkboxes; `ServicesPage` duplica botones de precio.

---

## 3. Pasada 2 · Hallazgos Transversales (Primitivos, Rust/SQLite, Impresión y Contratos API)

1. **Primitivos UI (`src/components/primitives/`):**
   - `DatePicker.tsx` (59 usos): no acepta tecleo directo (`12/04/1980` exige 6+ clics y scrollear 137 años).
   - `TimePicker.tsx` (10 usos): no acepta tecleo directo, `minuteStep = 5` impide minutos exactos (`09:07`), exige pulsar `Listo`.
   - `Select.tsx` (193 usos): sin búsqueda por subcadena ni tolerancia a acentos.
   - `Modal.tsx` (107 usos): sin `Ctrl/Cmd+Enter` para enviar y bug de restauración de foco en modales anidados (`!document.querySelector("dialog[open]")`).
   - `ToastHost.tsx`: oculto cuando hay cualquier `<dialog open>`, usa `MutationObserver` global + `setInterval(250ms)`.
2. **Atajos de teclado:** solo existen `Ctrl/Cmd+K` (solo pacientes) y `/` en `VademecumPage`. Faltan `Ctrl/Cmd+Enter`, `Ctrl/Cmd+S`, `/` consistente y atajos de Agenda (`T`, `Alt+←/→`, `N`).
3. **Sync reactivo y tormenta de IPCs:**
   - **Solo 1 evento push existente (`nightingale:sync-updated` en `src/shared/api/sync-events.ts`, añadido en `P-20261227-01` Ola 2)** → persisten **15 `setInterval` de polling/observación** (+ 1 cronómetro visual legítimo de 30 s sin IPC en `DailyQueuePanel.tsx`) y 58 llamadas directas sin caché a `getAccountView`/`getCoreStatus`/`get*Access` por navegación. Conviene ampliar ese mismo namespace `nightingale:*` (`nightingale:outbox-changed`, `nightingale:account-changed`).
   - **`start_watch` no despierta ante escrituras en `sync_outbox`:** borradores locales quedan atrapados hasta sync manual o SSE externo.
   - **Cambio multi-cuenta:** `identity_activate_account` soporta cambio sin logout, pero exige 3+ HTTP online (`verify_remote_identity = true`) y carece de catálogo/switch local-first desde SQLite.
4. **Escaneos SQLite O(N²) y ausencia de comandos batch en Rust:**
   - `patients` y `appointments` cargan todas las filas en memoria incluso en `get_appointment(id)`.
   - Faltan comandos batch atómicos en `clinical_records`, `inventory`, `appointments` y `account`.
5. **Muro de ~47 KB en adjuntos diagnósticos + violación `D03`:**
   - `UploadReportAttachment` envía `contentBase64` dentro de `/sync/operations` (`MAX_OPERATION_BYTES = 64 KiB` → ~47 KB reales) y `_apply_attachment` ejecuta `report_storage.save()` dentro de `transaction(db)` reteniendo el lock `FOR UPDATE`, mientras `subscriptions` y `billing` ya usan `UploadFile` multipart de 6 MB fuera de transacción. Además `report_storage.py` carece de `delete()` compensatorio.
6. **Impresión post-consulta:** imprimir un récipe (`REC`) exige 2 aperturas (`Copia farmacia` + `Copia paciente`) más actualización manual si está `pending`; 4 mecanismos distintos de impresión; grants entregan secreto crudo en vez de enlace/mensaje listo.
7. **Brechas en `nightingale-api`:**
   - **Ya implementado sin consumir en Desktop:** `subscriptions` (9 endpoints), `/v1/me/devices` (3), `periodontal-charts/compare`, `appointments/{id}/clinical-context`, y **sync automático BCV (`_bcv_sync_loop`)** ya activo cada hora (solo falta moverlo fuera del lifespan de Uvicorn a worker único con `pg_try_advisory_lock`).
   - **Contratos por mejorar:** `GET/SetMemberPermissions` unificado, invitaciones por código/token canjeable (sin UUID crudo), `CreateAndIssuePatientCharge` / `CreateAndEmitClinicalDocument` atómicos (8 tipos documentales), y `POST .../report-attachments` multipart (15 MB con `MAX_ATTACHMENT_BODY_BYTES`, `report_storage.delete()`, idempotencia por `attachmentId` y `change_log`).

---

## 4. Inventario de Poda de Código Muerto y Legacy (~2.500+ líneas)

- **Clínica:** `ClinicalEditorLegacyFields.tsx` (359 L), `ClinicalDentalSessionsAndLabPanel.tsx` (2 L).
- **Citas:** `AppointmentListPage.tsx` (264 L), `BookingSummary.tsx` (102 L), JSX de `AvailabilityPicker.tsx` (92 L), `BOOKING_DRAFT_KEY`.
- **Legacy `/desarrollo` (`DevelopmentPage.tsx`):** `CorePanel.tsx` (284 L), `SettingsPanel.tsx` (146 L), `ServicesPanel.tsx` (173 L), `SchedulingPanel.tsx` (19 L), `AgendaEditor.tsx` (239 L, tras portar `Editar` a `ScheduleSettingsPage`), `AvailabilityPanel.tsx` (131 L), `AppointmentsPanel.tsx` (24 L), `AgendaPanel.tsx` (164 L), `BookingPanel.tsx` (264 L), `AppointmentActions.tsx` (170 L).
- **Operativos / Onboarding:** bloque standalone muerto en `MetricsTab.tsx` (~95 L), `requestWelcomeWizard` / `pendingAutoWizardRef` en `OnboardingContext.tsx`, ruta huérfana `/pacientes/nueva` + `src/features/appointments/InlinePatientRegisterForm.tsx` (745 L) tras consolidar `PatientForm`.

---

## 5. Evaluación de Voz (`whisper.cpp`) e IA Híbrida (ACP + OpenRouter ZDR)

El diseño normativo completo vive en [docs/specifications/voice-and-ai-assistant.md](../../docs/specifications/voice-and-ai-assistant.md):
- **Voz local incluida (`whisper.cpp` sidecar + captura nativa `cpal`):** 100% offline, binario ligero vía `externalBin` (`tauri-plugin-shell`), modelos cuantizados *opt-in* SHA-256, borrado inmediato de audio, 3 modos (dictado en campo estilo Wispr Flow, captura/resumen de consulta estilo Granola con consentimiento visible en `ClinicalConsultationWorkspace`/`ClinicalVisitModals`, comandos por voz).
- **Opción 1 (Tu propia IA):**
  - **ACP oficial (`agent-client-protocol`):** `agy acp` (Google AI Pro / Workspace), Gemini CLI, Claude Code ACP, Codex ACP en `cwd` aislado denegando `fs/*`/`terminal/*` y desactivando herramientas nativas de archivo/shell mediante flags solo-MCP, conectados únicamente al **servidor MCP interno** (seudonimización estructurada + scrubbing *best-effort* de narrativa libre).
  - **BYOK** en `keyring` del SO (solo APIs de pago sin entrenamiento) + **LLM Local** (Ollama / LM Studio).
- **Opción 2 (Créditos Nightingale vía OpenRouter ZDR):** proxy stateless en `nightingale-api` (`ai_credits`) exigiendo `provider: { "data_collection": "deny", "zdr": true, "allow_fallbacks": false }` más enforcement ZDR-only en cuenta OpenRouter, reserva *worst-case* con TTL/reconciliación, recargas USD/VES a tasa BCV, 2 perfiles simples (*Rápido* / *Profundo*), y control de gasto por rol. **`AI-O02` (slugs públicos ZDR exactos + margen) y `AI-O07` (política de consumo por rol) permanecen abiertas antes de `API T09` / `Desktop T29`.**
- **Opción 3 (Tarifa plana IA):** **descartada** por incompatibilidad económica con `D21` (\$18/mes) y `SU-D08`.
- **Invariante clínico absoluto (`A02` / `R17` / `D52` / `D62`):** toda salida de IA pasa por una **Tarjeta de Borrador Revisable (Human-in-the-Loop)**; nunca diagnostica de forma autónoma, nunca pre-llena hallazgos normales ni escribe silenciosamente, en consultas `closed` (`D62`) solo propone borradores de adenda y excluye por defecto registros `is_adolescent_confidential`.
