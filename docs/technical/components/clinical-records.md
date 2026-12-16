# Registro clínico

## Propiedad y alcance actual

`clinical_records` posee el dominio, las vistas aceptadas, las intenciones locales, los proyectores, las consultas y los comandos de las doce secciones clínicas de Etapas 1–3. Pacientes conserva la ficha administrativa y Citas no crea ni invalida atenciones.

La implementación actual incluye perfil (con datos perinatales opcionales `gestational_age_weeks`, `gestational_age_days`, `birth_weight_g`), condiciones, alergias/intolerancias, atenciones, notas, antecedentes, mediciones (9 tipos: `blood_pressure`, `heart_rate`, `weight`, `temperature`, `oxygen_saturation`, `length`, `height`, `head_circumference`, `respiratory_rate`), vacunas (Etapas 1–2) y, de Etapa 3, medicación declarada, planes de cuidados con objetivos/acciones/revisiones, informes con resultados y adjuntos privados, plantillas (`dentistry` y `pediatrics`) y registros de especialidad con odontología, series y crecimiento individuales (`weight_for_age`, `length_height_for_age`, `weight_for_length`, `bmi_for_age`, `head_circumference_for_age`) con respaldo offline OMS LMS verificado por SHA-256 (`who_lms.rs`). Ningún contenido clínico se publica en Hub, mensajes, búsqueda pública, diagnóstico técnico o analítica general; la búsqueda de pacientes no lee tablas clínicas y la observabilidad emite solo códigos e identificadores de correlación.

Etapa 3 mantiene sus límites: la medicación declarada no es prescripción, consumo ni adherencia; las revisiones de planes no crean otros hechos; las plantillas solo publican `dentistry`; los tratamientos dentales nunca resuelven un hallazgo de forma implícita; las series y el crecimiento nunca se sintetizan sin conexión ni derivan percentiles, bandas ni cobertura OMS; el historial integrado emite solo las referencias publicadas (`declared_medication`, `care_plan`, `diagnostic_report`, `specialty_record`) y nunca entradas dentales, de plantilla o de subrecursos. El vademecum no pertenece a este componente: es un catálogo global de referencia, online y sin paciente, permiso clínico, SQLite u Outbox; su futuro propietario se fijará en otro plan. Prescripción, récipes, diagnóstico o decisiones automatizadas, extracción automática e integración con laboratorios siguen fuera. La referencia objetivo es la [especificación de escritorio para API v1.3](../../specifications/desktop-api-v1.3.md).

Esta etapa no incluye trabajo de presentación: no hay páginas, rutas ni componentes React nuevos. El cliente TypeScript tipado queda listo para un plan visual posterior.

## Datos y trabajo local actuales

Las migraciones `0012_clinical_records`, `0013_clinical_stage_three` y `0019_pediatric_measurements_and_perinatal` crean las vistas clínicas de Etapas 1–3, además de `clinical_local`, las mediciones pediátricas y los campos perinatales en `clinical_profile_view`. Todas las filas tienen ámbito cuenta/usuario/dispositivo. Las vistas no tienen cascadas hacia intenciones; `remove` y `reset` solo retiran vistas. La vista de plantillas es la única con ámbito de cuenta y clave compuesta `{templateId, version}`; `clinical_local.patient_id` admite `NULL` únicamente para intenciones de plantilla (CHECK en SQLite), sin UUID centinela.

Cada mutación autorizada escribe el provisional y `sync_outbox` en una transacción `IMMEDIATE`. La base es una versión aceptada positiva o la última operación local. Hay `NO_CHANGES`, conflicto de versión, hasta ocho dependencias y conservación tras reinicio. Un provisional se retira de la lectura solo con recibo aceptado y vista aceptada en la versión confirmada. Las lecturas de subrecursos (objetivos, acciones, revisiones, resultados, tratamientos) resuelven siempre sobre su propia vista, nunca sobre la tabla de la sección padre.

Las fechas históricas conservan `YYYY`, `YYYY-MM` o `YYYY-MM-DD`. `refuted` no equivale a `entered-in-error`; la anulación es terminal en todos los verticales. Los valores decimales viajan como strings (`"0"` distingue de ausente y nulo). Los campos requeridos anulables (`evaluationNote`, `correctionReason`, componentes de series, `zScore`) exigen la clave aunque su valor sea `null`.

Reglas específicas de Etapa 3 y Fase 1 en Rust: duplicado activo de hallazgo dental (mismo paciente/diente/superficie/tipo) rechazado localmente; FDI solo cuadrantes 1–4 permanentes (`1..=8`) y 5–8 primarios (`1..=5`, paridad con API); `performed` exige fecha válida; la versión aplicada `templateVersion` de un registro es inmutable y su payload jamás la envía; la subida de adjuntos valida tamaño y SHA-256 exactos antes de persistir; la descarga de contenido verifica bytes y huella contra los metadatos aceptados; el evaluador offline OMS LMS (`who_lms.rs` + `src-tauri/data/who_lms/`) verifica SHA-256 contra `manifest.json` y aplica edad corregida (`< 37` sem) y ajuste `0.7 cm`.

## Permisos actuales

`identity` consume doce niveles `none/read/read_write` resueltos por el servidor. Las instalaciones anteriores tienen alcance `NULL` hasta una respuesta válida; Rust no infiere permisos desde rol o `allowedActions`.

- `none`: sin lectura, escritura, captura, delta, historias ni resultados de esa sección.
- `read`: lectura local y remota; escritura denegada.
- `read_write`: ciclo local y remoto autorizado; API vuelve a validar al aceptar. Un asistente con `specialtyTemplates: read_write` administra plantillas: no se asume propietario.

Los doce campos son `clinicalProfile`, `conditions`, `allergies`, `encounters`, `notes`, `measurements`, `immunizations`, `antecedents`, `carePlans`, `declaredMedications`, `diagnosticReports` y `specialtyTemplates`. El escritorio consume el acceso efectivo resuelto y no aplica defaults por su cuenta; `clinicalAnalytics` no existe y las respuestas parciales o con campos desconocidos se rechazan. Vademecum no es una decimotercera sección.

`account` posee `SetMemberClinicalPermissions`, online-only, con UUID del miembro y versión de membresía. No pasa por Outbox. React no concede permisos. La recuperación de un recibo clínico histórico sin sección se deniega antes de leer su resultado.

## Captura, delta y consultas

La composición actual solicita `includeClinical=true`: todos los consumidores de Etapas 1–3 existen. Un cursor o captura anterior con otro alcance exige captura nueva. La vista y `baseCursor` se instalan juntas y conservan Outbox, recibos, conflictos e intenciones. Los 37 `entityType` seleccionan modelos exactos y `ClinicalProjector` escribe solo sus vistas; las plantillas usan su clave compuesta y conservan las versiones retiradas.

Las respuestas de Etapa 3 cambiaron respecto de la copia anterior y el consumidor las respeta: `CarePlanGoalResponse` e historia incluyen `evaluationNote`; `ReportAttachmentResponse` incluye `patientId`; `CorrectDiagnosticReport` exige el conjunto vigente completo de resultados; `SeriesResponse` añade `total` e independencia de paginación. Las plantillas necesarias para una captura usan `{templateId,version}` y pueden estar retiradas; la captura exige una plantilla aceptada activa.

Las capturas no contienen historias por versión, timeline, bytes de adjuntos ni analítica derivada. Etapa 3 solo añade estados vigentes y metadatos permitidos. Las historias, cambios de nacimiento, última visita compartida, resumen remoto, detalles no descargados, series y crecimiento usan GET específicos que reautorizan su sección en cada llamada. Los bytes se descargan por `/report-attachments/{attachment_id}/content` con `diagnosticReports` legible y reautorización; no hay URL pública ni `storageKey`.

HTTP no mantiene el mutex SQLite. El historial local devuelve referencias y cobertura `current_local`; no afirma ser una historia completa ni una curva actualizada sin conexión.

## IPC e interfaz actuales

Los comandos `clinical_*` son específicos, con DTO camelCase, campos desconocidos rechazados y ámbito derivado de la sesión Rust. `src/shared/api/clinical.ts` es el cliente tipado. No existe un comando clínico genérico, SQL ni envoltorio remoto arbitrario. Etapa 3 añade las familias de medicación declarada (8), planes de cuidados (31), informes/resultados/adjuntos (17), plantillas y registros de especialidad (10 locales + 6 remotos), odontología (11 locales + 6 remotos) y analítica online (`clinical_get_measurement_series`, `clinical_get_growth`).

La ficha está en `src/features/clinical/ClinicalRecordPage.tsx` y los editores en `ClinicalEditorPage.tsx`. La configuración de permisos está en `TeamClinicalSettingsPage.tsx`. Guardar significa persistencia local, no aceptación remota. Los errores conservan el formulario y las secciones revocadas no muestran contenido.

Estas rutas cubren Etapas 1–2. Las pantallas de Etapa 3 quedan para un plan visual posterior sobre los comandos entregados.

## Verificación y límites

Comandos ejecutados para acreditar el backend de Etapa 3 (C01–C11):

```sh
cargo test --workspace --locked            # 463 pruebas lib + suites de integración
cargo test --workspace --locked tests::components::sync::contract_tests
pnpm quality                               # build + tsc + fmt + clippy -D warnings + tests
pnpm build:desktop
git diff --check
```

La evidencia por hito está en `tasks/P-20261123-01-clinical-stage-3/evidence/` (C08 especialidad, C09 odontología, C10 analítica y privacidad, y la activación C11). Las pruebas usan datos ficticios, SQLite temporal y servidores loopback. Loopback no acredita API/OIDC real: la matriz real de dos perfiles (C12) sigue pendiente hasta disponer del entorno y sus casos no forzables quedarán registrados como pendientes. El vademecum está aceptado localmente en API, pero no tiene integración Rust ni revisión profesional acreditada. Cifrado, claves, bloqueo, copias seguras y datos reales requieren una aprobación independiente.

## Módulo de Pediatría (`P-20261213-01-pediatrics-module-desktop`, Fase 2 `2A–2C`)

- **`2A` Antropometría avanzada y signos vitales (`who_lms.rs`, `analytics.rs`):** evaluación local/en línea de velocidad ponderal (`g/día`), ventana fisiológica neonatal (pérdida $>10\%$ días 1–10 y recuperación tardía días 14–21), cruce informativo no bloqueante de $\ge 2$ carriles principales, rangos orientativos de FC/FR por grupo etario y presión arterial pediátrica AAP 2017 (`3–17` años) con tablas verificadas `SHA-256` (`src-tauri/data/aap2017_bp/`).
- **`2B` Inmunizaciones extendidas y reglas `CDC CDSi` (`immunization_rules.rs`, migración `0020`):** trazabilidad de `cvxCode`, `manufacturer`, `expirationDate`, `fundingSource`, `adverseEventNote` y `contraindicationNote`; evaluador puro offline/online de esquema pediátrico (*catch-up* sin reinicio, separación de `28 d` en vacunas vivas atenuadas distintas y ventana estricta de rotavirus).
- **`2C` Neurodesarrollo y tamizajes (`pediatric_development.rs`, migración `0021`):** flujo contextual Niño Sano por edad, evaluaciones en 4 esferas con bandera roja informativa no bloqueante por regresión y 11 tamizajes puntuados (`M-CHAT-R/F <= 20`, `PHQ-9A <= 27`, `EPDS <= 30`, `ASQ-3`, neonatales y sensoriales) bajo permiso `encounters`, con Outbox idempotente y proyecciones `sync` en `ClinicalProjector`.
- **Aislamiento por cuenta:** la captura activa depende del módulo `pediatrics` habilitado en la cuenta; al desactivarlo se conserva el historial en solo lectura.

## Módulo de Odontología (`P-20261213-02-dentistry-module-desktop`, Fase 3 `3A–3D`)

- **`3A` Odontograma de 3 capas (`dentistry.rs`, `ClinicalDentalSection.tsx`):** separación estricta de capas `preexisting` (inmutable), `current` y `planned` con dentición permanente, decidua y mixta, navegación espacial por teclado y aislamiento total respecto a finanzas e historia clínica integrada.
- **`3B` Periodontograma de 6 sitios (`periodontogram.rs`, migración `0023`, `ClinicalPeriodontogramPanel.tsx`):** registro por pieza FDI con cálculo determinista de `NIC`, `% BOP`, bolsas $\ge 4\text{ mm}$, movilidad y furcación, avance automático de teclado al capturar profundidades y comparación longitudinal sin diagnósticos automáticos.
- **`3C` Planes por fases y alternativas (`care.rs`, `ClinicalCarePlansSection.tsx`):** `treatmentPhase` (fases 1–5), `clinicalLifecycleStatus`, alternativas `Plan A / Plan B / Plan C` con rechazo `CONFLICT` ante doble selección activa, indicador `isProvisionalOverdue` y cero precios o presupuestos.
- **`3D` Sesiones, laboratorio, imagenología FDI y cruce sistémico (`dental_sessions.rs`, migración `0024`, `reports.rs`, `systemic_crosscheck.rs`):** notas clínicas por rama (`endodontics`, `operative`, `periodontics`, `surgery`), órdenes de laboratorio protésico con máquina de estados, estudios `imaging` tipados por modalidad odontológica y `teethFdi`, y evaluador local no bloqueante de 9 señales sistémicas (`ClinicalDentalSystemicBanner.tsx`) con degradación explícita en `missingReadSections` si faltan permisos de lectura.

## Odontopediatría y Sinergia Agenda ↔ Clínica (`P-20261214-01-pediatric-dentistry-synergy-desktop`, Fase 4 `4A–4C`)

- **`4A` Composición `pediatric_dentistry` y tope ponderal AAPD (`anesthetic_ceiling.rs`, `record-helpers.ts`, `ClinicalPediatricDentistryPanel.tsx`):** habilita la composición natural de Pediatría + Odontología en cuentas con `pediatric_dentistry` (o `pediatrics` + `dentistry` activos), con dentición `mixta` por defecto para menores de 18 años. El evaluador puro offline calcula dosis máximas ponderal y absoluta y cartuchos (`1.8 ml` por defecto o volumen configurable) para las 6 formulaciones AAPD usando el último peso válido en SQLite o un peso manual de referencia no bloqueante, sin acoplarse al `vademecum`.
- **`4B` Protocolos preventivos odontopediátricos (`pediatric_preventive.rs`, migración `0026_pediatric_dental_preventive.sql`, `sync`):** persistencia tipada bajo `specialty_templates` (`cariesRiskLevel`, `eruptionStage`, `fluorideVarnishApplied`/`Product`/`NextDueDate`, `sealantTeethFdi`, `eruptingTeethFdi`, `exfoliatingTeethFdi` limitado a temporales `51–85`, guías y notas), con historial en solo lectura al desactivar el módulo y sin precios ni presupuestos.
- **`4C` Sugerencias editables Clínica ↔ Agenda (`follow_up_suggestions.rs`, `ClinicalFollowUpSuggestionsPanel.tsx`, `AppointmentDetail.tsx`):** evaluación local de hasta 5 orígenes (`pediatric_control`, `immunization_next_dose`, `dental_lab_order`, `dental_provisional`, `fluoride_varnish`) ordenada por urgencia (`overdue`, `upcoming`, `routine`) con degradación explícita en `missingReadSections`; navega a un borrador editable en `/cita/nueva` con etiqueta estrictamente neutra y confirmación manual obligatoria en Agenda, y resuelve el contexto inicial Agenda → Clínica según el módulo activo sin ocultar el historial.
