# Especificación del escritorio para Nightingale API v1.3

**Versión:** 0.3
**Fecha:** 2026-11-22
**Estado:** Borrador para revisión del usuario
**Ámbito:** Alineación documental del consumidor Rust/SQLite con el corte actual de `api-v1.3`, incorporación de las Etapas clínicas 1–3 y consulta online del vademecum al objetivo del escritorio
**Contrato remoto:** `contractVersion=1`, revisión de modelos `api-v1.3`

## 1. Propósito y estado

Este documento define el comportamiento objetivo del repositorio `nightingale` para consumir el corte 2026-11-22 de Nightingale API. Comprende cuatro resultados relacionados, pero activables de forma independiente mediante planes posteriores:

1. Actualizar el consumidor administrativo y transversal desde el corte contractual anterior, conservando los recorridos ya implementados.
2. Conservar y hacer compatible con el nuevo bundle la vertical clínica local-first de Etapas 1 y 2.
3. Incorporar Etapa 3 al objetivo del escritorio: medicación declarada, planes de cuidados, informes/resultados con adjuntos, plantillas y registros de especialidad, odontología y analítica individual.
4. Incorporar el vademecum venezolano global como consulta online de solo lectura, separado de la medicación declarada por paciente y sin almacenamiento offline ni sincronización.

La especificación sirve como fuente para revisar alcance, derivar planes y comprobar entregas. No acredita implementación, no autoriza por sí sola desarrollo y no sustituye la revisión de cada plan derivado.

### 1.1 Estado que no debe confundirse

- El servidor publica las Etapas 1–3 en este bundle. Su checkpoint C12 de Etapa 3 fue aceptado el 2026-11-18; esa aceptación pertenece al servidor y no al consumidor.
- El escritorio implementa Etapas 1 y 2 contra el corte anterior, con ocho permisos y nueve proyectores clínicos. Sus pruebas usan datos ficticios, SQLite y servidores sintéticos; la matriz real con API/OIDC sigue pendiente.
- Etapa 3 no está implementada en Rust, SQLite, IPC o React. Este documento no declara nuevas migraciones, modelos, comandos o pantallas como existentes.
- El vademecum está implementado y aceptado localmente en API para este corte, pero no tiene consumidor Rust, pantalla React, caché local o proyección de sincronización en el escritorio.
- El consumidor actual no puede considerarse compatible con todo el nuevo alcance por conservar el mismo `modelRevision`. Debe actualizarse antes de activar las nuevas secciones.
- La actualización contractual y documental no cambia código ni la configuración actual de `includeClinical`.

## 2. Lenguaje normativo

- **Deberá:** requisito obligatorio para declarar implementada la parte correspondiente de esta especificación.
- **No deberá:** prohibición obligatoria.
- **Debería:** recomendación que solo podrá omitirse con una razón documentada en el plan afectado.
- **Podrá:** alternativa permitida que no cambia el resultado requerido.
- **Pendiente:** decisión que no puede darse por resuelta mediante documentación o implementación.
- **Actual:** comportamiento existente en el escritorio, con la evidencia y los límites indicados.
- **Objetivo:** comportamiento aprobado para una entrega posterior, todavía no acreditado.

Las formas HTTP, nombres de acciones, campos, enumerados y reglas del servidor son obligatorios desde el contrato importado. Los nombres de componentes y vistas locales fijan responsabilidades del escritorio; no reproducen el esquema PostgreSQL del servidor ni reservan migraciones.

## 3. Fuentes y precedencia

### 3.1 Fuente contractual fija

La referencia remota es la copia completa de [Nightingale API v1.3](../contracts/api-v1/nightingale-api.md), con corte 2026-12-12 (`nightingale-api/P-20261211-01-specialty-core-foundation`) y este origen verificable:

| Dato | Valor fijado |
|---|---|
| Fuente | Árbol de `nightingale-api` tras `C03` de `P-20261211-01-specialty-core-foundation` (base commit `7ede8abf138814947ebdb6617daf830429373b1d`) |
| Generación | Exportación oficial completa en `nightingale-api/contracts/api-v1/` mediante `scripts/export_contracts.py` (`--check` verificado) |
| `contractVersion` | `1` |
| `modelRevision` | `api-v1.3` |
| `sourceHead` del manifiesto | `7ede8abf138814947ebdb6617daf830429373b1d` |
| `sourceSha256` | `a3300d3530620709fe275b762bfdbc232f51d1d1d9b25043b9110651b4cb6b1f` |
| Rutas OpenAPI | 168 |
| Esquemas HTTP | 324 |
| Acciones de escritura por lote | 122 (16 online-only) |
| Permisos | 12 secciones de `ClinicalPermissions` + 2 permisos de `ClinicalDocumentPermissions` |
| Proyecciones de sincronización | 45 |

El corte anterior del 2026-12-06 (`00162f4f4b42e25933cd434296d773eb6fb621870231fa2585747eb3398b8bde`, 168 rutas, 323 esquemas, 120 acciones) y el corte 2026-11-22 (`6bf5dbfc8de399670d8d7b59f4569bbd4e4094db`, 117 rutas, 205 esquemas, 104 acciones, 37 proyecciones) se conservan como referencia histórica. Como `modelRevision` no cambió respecto de cortes anteriores, los consumidores deberán fijar también origen y huellas.

Los artefactos normativos son:

- [OpenAPI](../contracts/api-v1/openapi.json) para rutas y modelos HTTP.
- [Modelos públicos](../contracts/api-v1/public-models.schema.json) para respuestas y proyecciones.
- [Operaciones aceptadas](../contracts/api-v1/accepted-operations.schema.json) para envoltorios y payloads.
- [Capacidades](../contracts/api-v1/capabilities.json) para acciones, acciones online y límites.
- [SSE](../contracts/api-v1/sse.schema.json) para avisos.
- [Manifiesto](../contracts/api-v1/manifest.json) para huellas y origen.
- [Ejemplos ficticios](../contracts/examples.json) para casos comprobados por el propietario del contrato.

Estos artefactos no se editarán en el escritorio. Una actualización llegará como exportación completa desde `nightingale-api`. El plan de consumo fijará revisión, origen y huellas antes de cambiar modelos.

### 3.2 Advertencias sobre narrativa de origen

La guía portable incluida conserva recuentos y alcance de Etapas 1–2. Es una copia fija útil para el consumo base, pero no describe todo este bundle. Para formas y disponibilidad actual prevalecen los JSON.

La narrativa histórica de `docs-for-desktop/docs/api-v1.md` también contiene diseño anterior con una futura `api-v1.4`, `clinicalAnalytics` y `LinkReportAttachment`. Esas formas no están publicadas en este corte y no se utilizarán. Las plantillas se consultan bajo la ruta de cuenta indicada por OpenAPI, no bajo una ruta de paciente supuesta por texto anterior.

### 3.3 Fuentes del escritorio

- [Plan Maestro de Desarrollo](../master-plan.md).
- [Arquitectura técnica](../technical-architecture.md).
- [ADR del motor transversal](../decisions/desktop-core-engine.md).
- [Guía de sincronización](../technical/components/sync.md).
- Guías de [identidad](../technical/components/identity.md), [cuenta](../technical/components/account.md) y [registro clínico](../technical/components/clinical-records.md).
- [Plan Maestro de Diseño e Interfaz](../design-master-plan.md).

### 3.4 Reglas de precedencia

1. Para transporte, autorización y aceptación remota prevalecen el contrato fijo y los artefactos generados.
2. Para operación local, propiedad de componentes y presentación prevalecen las decisiones vigentes del escritorio.
3. Esta especificación define el objetivo del consumidor; no crea otra fuente de rutas o modelos remotos.
4. El usuario aprobó el 2026-11-18 adoptar Etapas 1–3 como objetivo documentado. Las fuentes generales se alinearán con esa decisión sin borrar el historial.
5. Si una forma nueva del servidor exige cambiar este documento, primero se recibirá la exportación completa y después se revisará el impacto en el escritorio.
6. Los planes históricos conservan su alcance y evidencia. Este documento no reabre ni amplía retroactivamente sus tareas.

## 4. Delta contractual de los cortes 2026-12-06 y 2026-12-12

El corte 2026-12-12 (`sourceSha256=a3300d3530620709fe275b762bfdbc232f51d1d1d9b25043b9110651b4cb6b1f`) añade sobre 2026-12-06: 1 esquema (`SpecialtyModule`), 2 acciones (`UpdateAccountSpecialtyModules` online-only [16 total] y `SetPatientPerinatalProfile` offline-allowed [122 total]), `AccountResponse.enabledSpecialtyModules`, ampliación de `MeasurementKind` (`length`, `height`, `head_circumference`, `respiratory_rate`), campos perinatales en `ClinicalProfileResponse`, `GrowthPoint` en días (`ageDays`, `correctedAgeDays`, `xValue`, `xUnit`, `percentile`, `lengthHeightAdjustmentCm`), el indicador `head_circumference_for_age` y `specialty="pediatrics"` en plantillas.

La comparación estructural base se realizó entre la copia fija del escritorio del 2026-11-22 y la exportación oficial del 2026-12-06 (`sourceHead=7ede8abf138814947ebdb6617daf830429373b1d`). No se retiraron rutas, acciones, esquemas ni modelos de estado anteriores.

| Aspecto | Corte 2026-11-22 | Corte 2026-12-06 | Obligación del escritorio |
|---|---:|---:|---|
| Versión del contrato remoto | 1 | 1 | Conservar envoltorio y compatibilidad. |
| Revisión de modelos | `api-v1.3` | `api-v1.3` | Fijar también origen y huellas. |
| Rutas OpenAPI | 117 | 168 | +51 rutas (12 de documentos clínicos; 39 de facturación/suscripciones/operador fuera del alcance actual del escritorio). |
| Esquemas HTTP | 205 | 323 | +118 esquemas (documentos clínicos, concesiones, QR, facturación, suscripciones y operador). |
| Acciones por lote | 104 | 120 | +16 acciones: 8 de documentos clínicos (4 borradores offline + 4 online-only) y 8 de facturación/precios (fuera de alcance actual). |
| Acciones online-only | 11 | 15 | +4: `EmitClinicalDocument`, `SupersedeClinicalDocument`, `VoidClinicalDocument`, `SetMemberClinicalDocumentPermissions`. |
| Permisos de documentos | No publicado | `ClinicalDocumentPermissions` | Dos campos (`clinicalDocumentsRead`, `clinicalDocumentsDraft`: `none`/`granted`) en `AccessResponse`. |
| Proyecciones | 37 tipos | 45 tipos | +8 (`clinical_document`, `appointment_booking_reason`, y 6 de facturación/precios/suscripciones). |
| `ClinicalEntryType` | 11 valores | 12 valores | Incorpora `clinical_document` para referencias en timeline. |

### 4.1 Delta histórico hasta el corte anterior

El corte 2026-11-22 avanzó desde el 2026-11-18: 113→117 rutas (cuatro lecturas online de vademecum), 176→205 esquemas, 104 acciones con actualización de `CorrectDiagnosticReport`, `evaluationNote` en objetivos, `patientId` en adjuntos y paginación/`total` en series.

El corte 2026-11-18 avanzó desde el 2026-11-16: 78→113 rutas, 127→176 esquemas, 66→104 acciones, ocho→doce permisos y 25→37 proyecciones. Incorporó las 35 lecturas y 38 acciones de Etapa 3, adjuntos y analítica individual.

El corte 2026-11-16 había avanzado desde `api-v1.1` a `api-v1.3`: 46→78 rutas, 70→127 esquemas, 42→66 acciones, diez→once acciones online y 16→25 proyecciones. Incorporó las Etapas 1 y 2, `clinicalPermissions`, `includeClinical`, `clinicalSections` y `SetMemberClinicalPermissions`.

Estos deltas quedan como antecedentes. La comparación normativa de esta versión es la tabla del corte 2026-11-22.

## 5. Alcance funcional objetivo

### 5.1 Alineación transversal incluida

- Fijar revisión, origen y huellas en capturas, modelos de transporte, ejemplos y pruebas.
- Consumir doce niveles dentro del acceso efectivo de cuenta.
- Soportar los nuevos valores de `OperationState` sin confundir recibo con proyección.
- Seleccionar explícitamente el alcance clínico de capturas y cursores.
- Conservar el comportamiento administrativo existente.
- Mantener `SetMemberClinicalPermissions` como operación online del propietario.
- Autorizar antes de leer recibos, incluidos recibos clínicos históricos sin sección, que se deniegan sin adivinar su alcance.

### 5.2 Etapas 1 y 2 incluidas

- Perfil clínico y sexo al nacer.
- Condiciones y alergias/intolerancias, con revisión de información por sección.
- Atenciones clínicas y última visita.
- Notas independientes o vinculadas a una atención.
- Mediciones y resumen de últimas tomas válidas.
- Vacunas.
- Antecedentes personales, familiares y otros.
- Historial clínico integrado por referencias.
- Historias por versión y cambios de nacimiento mediante rutas contratadas.

### 5.3 Etapa 3 incluida

- Medicación declarada, con fuente, periodo y revisión profesional.
- Planes de cuidados con objetivos, acciones y revisiones.
- Informes diagnósticos, resultados estructurados y adjuntos privados.
- Plantillas y registros de especialidad con versión aplicada.
- Hallazgos y actuaciones de odontología.
- Series individuales de mediciones y crecimiento con referencias OMS y límites explicados.

### 5.4 Vademecum global incluido

- Productos vigentes y monografías del registro venezolano publicados por el release activo de API.
- Búsqueda acotada por nombres, alias, registro, principio activo, identificadores canónicos e ingredientes/ATC según OpenAPI.
- Contexto de catálogo con versión de esquema, fecha de corte, aviso médico y huella de fuente.
- Fuentes, procedencia, revisión y calidad de vínculos/resolución visibles; el contenido pendiente no se presentará como aprobado.
- Consulta autenticada online para propietario y asistente activos, sin permiso clínico adicional y sin datos de pacientes.
- Sin caché offline, Outbox, capturas, delta, escrituras, flujo de revisión o acceso público en esta versión.

El vademecum es contenido de referencia global. No se convertirá en medicación declarada, prescripción, recomendación, interacción o alerta para un paciente por el solo hecho de consultarlo.

### 5.4.1 Documentos clínicos incluidos (alcance aprobado el 2026-12-06)

- Récipes (con copia para farmacia y copia con posología para el paciente) y órdenes de diagnóstico imprimibles con espacio para firma y sello manuscritos sobre papel.
- Instantáneas inmutables al emitir, numeración legible por tipo (`REC-YYYY-NNNNNN` / `ORD-YYYY-NNNNNN`), sustitución/anulación sin borrado, PDF privado recuperable y código QR de verificación mínima sin contenido clínico público.
- El contrato oficial (`P-20261117-04-clinical-documents`) ya forma parte de la copia importada el 2026-12-06; su consumidor e interfaz de escritorio quedan definidos en el plan borrador [P-20261206-02-clinical-documents-desktop](../../tasks/P-20261206-02-clinical-documents-desktop/plan.md) bajo permisos explícitos de documento/profesional (sin heredar emisión de `notes` ni convertir récipes en medicación declarada) y permanecen pendientes de implementación en Rust/SQLite/React.

### 5.5 Exclusiones

Esta especificación no incorpora:

- Firma electrónica/digital, envío electrónico a farmacias o redes de prescripción, y conversión automática de récipes en medicación declarada.
- Consumo, dispensación, administración o adherencia de medicación inferidos.
- Diagnósticos, recomendaciones o decisiones clínicas automatizadas.
- Interacciones, dosis recomendadas, alertas clínicas o toxicidad.
- Extracción automática de resultados o integración con laboratorios.
- Conformidad o intercambio general FHIR.
- Suscripciones, facturación, pagos o seguros.
- Micrositios, accesos del paciente o cualquier contrato del Patient Hub.
- Mensajería, WhatsApp, n8n, lista de espera o analítica operativa/poblacional.
- Gestión pública de clínicas o nuevas funciones administrativas de varias sedes.
- Datos reales, despliegue de producción, saturación o acreditación de seguridad operativa.

Las entidades clínicas no se publicarán en Hub, mensajes, búsquedas públicas, analítica general o recursos de terceros. La analítica individual contratada no abre esas superficies.

## 6. Arquitectura y propiedad del escritorio

### 6.1 Componentes

| Componente | Responsabilidad objetivo | Límite |
|---|---|---|
| `identity` | Conservar última autorización válida, `allowedActions`, doce `clinicalPermissions`, versión de membresía y `permissionEpoch`. | No concede permisos por rol ni aplica defaults remotos por cuenta propia. |
| `account` | Lectura y cambio online de permisos de asistentes por el propietario. | No registra `SetMemberClinicalPermissions` en Outbox. |
| `sync` | Transporte, Outbox, recibos, capturas, delta, cursores, SSE y composición atómica de proyectores. | No decide reglas clínicas ni filtra contenido por conjetura. |
| `patients` | Identidad y datos administrativos, documentos y contactos. | No almacena contenido clínico en vistas administrativas. |
| `appointments` | Ciclo administrativo de citas e historia. | Completar una cita no crea una atención clínica. |
| `clinical_records` | Dominio, casos de uso, vistas aceptadas, intenciones, consultas, proyecciones y comandos de las doce secciones. | No posee ficha administrativa, citas, permisos de cuenta ni aceptación remota. |
| React | Presentar secciones permitidas, formularios y resultados mediante clientes Tauri tipados. | No decide permisos, versiones, validez clínica ni transiciones. |
| Consumidor de vademecum por asignar en su plan | Consultas HTTP online, contexto del catálogo y presentación de productos/monografías mediante un adaptador Rust tipado. | No pertenece a `clinical_records`, no almacena contenido local ni crea hechos clínicos; este documento no crea un componente vacío. |

Se conservará un componente `clinical_records` cohesivo. Sus límites internos podrán separar módulos por bloque, pero tendrán un único propietario de persistencia y proyección. Esta especificación no exige reproducir los componentes internos de API.

### 6.2 Independencia de hechos administrativos y clínicos

- Una cita y una atención son entidades distintas; una atención podrá existir sin cita y una cita podrá tener varias.
- `CompleteAppointment` y `MarkAppointmentNoShow` no crearán atenciones; cancelar una cita no invalidará una atención.
- Una nota no creará condición, atención, diagnóstico, tratamiento o última visita.
- Un antecedente familiar no se convertirá en condición del paciente.
- Medicación declarada no será prescripción, consumo ni adherencia.
- Completar una acción no evaluará un objetivo; cargar un adjunto no acreditará un informe ni extraerá resultados.
- Una plantilla no rellenará hallazgos normales, respuestas o hechos ausentes.
- Ningún texto libre se interpretará para producir codificación, recomendación o efecto clínico automático.

### 6.3 Datos locales actuales y objetivo

La implementación actual mantiene nueve vistas aceptadas y `clinical_local` para Etapas 1–2. Esas tablas y su migración no cambian por esta especificación.

El objetivo de Etapa 3 requerirá, mediante un plan y migración aprobados, vistas separadas para:

| Grupo local objetivo | Contenido |
|---|---|
| Medicación declarada | Estado vigente, fuente, fechas, revisión y validez. |
| Planes | Plan, objetivos, acciones y revisiones como estados relacionados, no un agregado genérico sin tipos. |
| Informes | Informe, resultados vigentes y metadatos permitidos de adjuntos. |
| Adjuntos | Metadatos y huella; nunca bytes dentro de snapshot/delta. |
| Especialidad | Plantilla, registro y `templateVersion` aplicada. |
| Odontología | Hallazgo y actuación con pieza, superficie, tipos y estados contratados. |
| Intenciones | Acción, entidad, base, dependencias y payload contractual exacto; para adjuntos incluye los bytes requeridos por la operación. |

Todas las filas tendrán ámbito de cuenta, usuario y dispositivo. Las vistas aceptadas no tendrán cascadas que eliminen intenciones. `remove` y `reset` retirarán únicamente vistas del ámbito indicado y conservarán Outbox, conflictos, rechazos y recibos.

Los nombres físicos y el identificador de migración se decidirán después de comprobar las migraciones existentes. Ninguna tabla de esta sección se considera creada.

El vademecum no añade tablas, metadatos de cursor ni contenido a `clinical_local`. Su contrato es online y no ofrece sincronización; cualquier caché futura requeriría una decisión y un contrato nuevos, no una convención local implícita.

## 7. Acceso y permisos clínicos

### 7.1 Modelo efectivo

`ClinicalPermissions` contiene doce campos. Cada nivel será `none`, `read` o `read_write`:

| Campo de permiso | `ClinicalSection` | Cobertura |
|---|---|---|
| `clinicalProfile` | `profile` | Perfil y cambios de nacimiento. |
| `conditions` | `conditions` | Condiciones y revisión de su sección. |
| `allergies` | `allergies` | Alergias y revisión de su sección. |
| `encounters` | `encounters` | Atenciones y última visita. |
| `notes` | `notes` | Notas. |
| `measurements` | `measurements` | Mediciones, resumen, series y crecimiento. |
| `immunizations` | `immunizations` | Vacunas. |
| `antecedents` | `antecedents` | Antecedentes. |
| `declaredMedications` | `declared_medications` | Medicación declarada. |
| `carePlans` | `care_plans` | Planes, objetivos, acciones y revisiones. |
| `diagnosticReports` | `diagnostic_reports` | Informes, resultados, metadatos y bytes de adjuntos. |
| `specialtyTemplates` | `specialty_templates` | Plantillas, registros y odontología. |

No existe `clinicalAnalytics` en el contrato generado. Las dos consultas de analítica usan `measurements`. El vademecum no añade una decimotercera sección: su acceso común exige usuario, pertenencia, cuenta y dispositivo activos, sin consultar permisos clínicos ni datos de pacientes.

- `none`: no permitirá lecturas locales o remotas, historias, resúmenes, captura, delta, resultados, derivados ni contenido de esa sección.
- `read`: permitirá lecturas e historias y, para adjuntos, descarga autorizada; no creará escrituras ni recuperará resultados de escritura.
- `read_write`: permitirá lectura, intenciones y recuperación autorizada de resultados.

El propietario tiene acceso completo. Los doce campos del esquema admiten default `read_write` para compatibilidad de payloads que omitan secciones. El escritorio no calculará esos defaults: consumirá el acceso efectivo resuelto por API y no deducirá permiso desde `owner`, `assistant` o `allowedActions`.

### 7.2 Trabajo offline

- La última versión válida regirá lectura y escritura local permitida.
- Una sección que cambia a `none` dejará de mostrarse cuando el dispositivo reciba esa autorización.
- Una intención creada con `read_write` podrá ser rechazada si al aceptarla el permiso vigente es `read` o `none`.
- El escritorio conservará la intención rechazada para revisión autorizada, sin atribuirla a otra persona ni exponer su contenido a quien ya no tenga permiso.
- La fecha del cliente no acredita permiso anterior ni orden de commit.

### 7.3 Administración y recuperación de resultados

`SetMemberClinicalPermissions`:

- Será exclusiva del propietario y online-only.
- Usará UUID del miembro, versión de membresía y `ClinicalPermissionsPayload` exacto.
- Actualizará versión de membresía y `permissionEpoch` cuando API la acepte.
- Exigirá nueva captura porque cambia el alcance firmado del cursor.
- Podrá cerrar el SSE del alcance anterior.

La lectura administrativa usa `GET A/members/{user_id}/clinical-permissions`. `MemberClinicalPermissionsResponse` también podrá aparecer como `OperationState`; no será otra proyección `membership`.

La autorización precederá a duplicados y consulta de resultados. Un recibo de acción clínica histórica sin sección se denegará antes de leer el resultado; no se reutilizará `operationId` para eludir una revocación ni se inventará una sección para recuperarlo.

## 8. Operaciones y catálogo clínico

Todas las escrituras clínicas, salvo la administración online de permisos, podrán registrarse localmente con el permiso vigente una vez implementado su consumidor. Usarán UUIDv7 del cliente, `expectedVersion=0` al crear y una versión positiva o base local encadenada al modificar.

### 8.1 Etapas 1 y 2

| Área | Acciones |
|---|---|
| Permisos | `SetMemberClinicalPermissions` |
| Perfil | `SetPatientSexAtBirth` |
| Condiciones | `CreatePatientCondition`, `UpdatePatientCondition`, `InvalidatePatientCondition` |
| Revisión | `SetPatientClinicalSectionReview` |
| Alergias | `CreatePatientAllergyIntolerance`, `UpdatePatientAllergyIntolerance`, `InvalidatePatientAllergyIntolerance` |
| Atenciones | `CreatePatientEncounter`, `UpdatePatientEncounter`, `InvalidatePatientEncounter` |
| Notas | `CreatePatientNote`, `UpdatePatientNote`, `InvalidatePatientNote` |
| Mediciones | `RecordPatientMeasurement`, `CorrectPatientMeasurement`, `InvalidatePatientMeasurement` |
| Vacunas | `RecordPatientImmunization`, `UpdatePatientImmunization`, `InvalidatePatientImmunization` |
| Antecedentes | `CreatePatientAntecedent`, `UpdatePatientAntecedent`, `InvalidatePatientAntecedent` |

### 8.2 Medicación declarada

`DeclarePatientMedication`, `UpdatePatientDeclaredMedication`, `ReviewPatientDeclaredMedication`, `InvalidatePatientDeclaredMedication`.

La revisión será una acción propia y conservará la fuente; no se implementará como un patch genérico ni como prescripción.

### 8.3 Planes de cuidados

- Plan: `CreatePatientCarePlan`, `UpdatePatientCarePlan`, `InvalidatePatientCarePlan`.
- Objetivos: `AddCarePlanGoal`, `UpdateCarePlanGoal`, `EvaluateCarePlanGoal`, `InvalidateCarePlanGoal`.
- Acciones: `AddCarePlanAction`, `UpdateCarePlanAction`, `CompleteCarePlanAction`, `InvalidateCarePlanAction`.
- Revisiones: `AddCarePlanReview`, `InvalidateCarePlanReview`.

### 8.4 Informes, resultados y adjuntos

- Informes: `CreateDiagnosticReport`, `UpdateDiagnosticReport`, `CorrectDiagnosticReport`.
- Resultados: `AddDiagnosticReportResult`, `UpdateDiagnosticReportResult`, `InvalidateDiagnosticReportResult`.
- Adjuntos: `UploadReportAttachment`, `InvalidateReportAttachment`.

`CorrectDiagnosticReport` exige `correctionReason` y `results`, el conjunto vigente completo con `resultId` y contenido tipado por elemento. No se sustituirá por `UpdateDiagnosticReport`. La aceptación versiona informe y resultados juntos, conserva los resultados sin cambios, crea los nuevos y anula los omitidos; el payload anterior sin `results` recibe `VALIDATION_ERROR`.

`UploadReportAttachment` usa `patientId`, `fileName`, `contentType`, `byteSize`, `sha256`, `contentBase64` y `reportId` opcional según el esquema. Cuando `reportId` está presente, vincula el adjunto y versiona el informe de la misma ficha en la misma aceptación. `ReportAttachmentResponse` incluye `patientId` requerido y `reportId` anulable. La operación no figura como online-only; el futuro Outbox deberá conservar exactamente esos datos y sus límites, sin afirmar que el consumidor actual ya los soporta.

No existe `LinkReportAttachment` en el catálogo publicado.

### 8.5 Plantillas, registros y odontología

- Plantillas: `CreateSpecialtyTemplate`, `UpdateSpecialtyTemplate`, `RetireSpecialtyTemplate`.
- Registros: `CaptureSpecialtyRecord`, `UpdateSpecialtyRecord`, `InvalidateSpecialtyRecord`.
- Hallazgos: `RecordDentalFinding`, `UpdateDentalFinding`, `ResolveDentalFinding`, `InvalidateDentalFinding`.
- Actuaciones: `AddDentalTreatment`, `UpdateDentalTreatment`, `InvalidateDentalTreatment`.

### 8.6 Reglas comunes de operaciones

- Los payloads se validarán contra `accepted-operations.schema.json` y `payloadModels` de `capabilities.json`.
- No se aceptarán campos desconocidos, acciones renombradas ni un payload clínico genérico.
- Un patch tendrá al menos un campo; ausencia conserva y `null` solo retira valores anulables.
- En altas y acciones completas, la huella normaliza los campos opcionales ausentes según el contrato. En parches `Update…` y `CorrectPatientMeasurement`, conserva los campos presentes: omisión y `null` difieren cuando la escritura les da efectos distintos.
- Un recibo antiguo de `CorrectPatientMeasurement` cuya huella histórica coincida recupera `duplicate` para cualquiera de las variantes ambiguas, sin repetir efectos; no se reconstruirá el payload antiguo ni se aplicará esa ambigüedad a recibos nuevos.
- Un cambio sin diferencia producirá `NO_CHANGES`, sin nueva versión ni intención redundante.
- La anulación por error será terminal y conservará historia en API.
- Las referencias provisionales encadenables se declararán en `dependsOn`, hasta ocho IDs, sin duplicados ni ciclos.
- La clave idempotente será `(accountId, actorUserId, operationId)`.
- Ante respuesta perdida se consultará o reintentará exactamente la misma operación.
- Reutilizar el ID con otro contenido producirá `IDEMPOTENCY_CONFLICT`; un duplicado no eludirá permisos vigentes.
- `RESULT_EXPIRED` exigirá revisar el estado actual antes de crear otra intención.

## 9. Reglas funcionales de Etapas 1 y 2

### 9.1 Perfil, condiciones y alergias

- `sexAtBirth` será opcional y conservará su fuente; no se inferirá.
- La edad se calculará desde nacimiento y fecha del hecho; no será editable.
- Un perfil ausente devolverá versión 0 sin crear escritura remota.
- Las fechas históricas aceptarán `YYYY`, `YYYY-MM` o `YYYY-MM-DD` donde el modelo lo admita y conservarán precisión.
- Condiciones y alergias usarán texto libre, fuente, estado clínico y verificación separados.
- Lista vacía no significará «sin condiciones» o «sin alergias».
- Las revisiones distinguirán `not_recorded`, `not_asked`, `unknown`, `none_known` y `has_entries`.
- `refuted` no equivaldrá a `entered-in-error`.

### 9.2 Atenciones, notas y antecedentes

- Registrar una atención afirmará que ocurrió; no existirán estados de planificación, firma o cierre.
- `attendingProfessionalId` será obligatorio al crear.
- La última visita será el `occurredAt` de la última atención válida de esa cuenta/paciente.
- Una nota podrá existir sin atención y su cuerpo será obligatorio al crear.
- Los antecedentes usarán `personal`, `family` u `other`; `family` exigirá `relatedPersonDescription`.

### 9.3 Mediciones y vacunas

- Se conservarán los cinco tipos y unidades existentes: peso, temperatura, saturación, frecuencia cardíaca y presión arterial.
- Nueva toma usará ID nuevo; corrección conservará ID y añadirá versión.
- Las series se ordenarán por `measuredAt`; el resumen seleccionará la última toma válida por tipo.
- Los rangos serán límites técnicos de captura, no umbrales clínicos ni alertas.
- `administered_here` exigirá atención válida de la misma ficha; una vacuna declarada no acreditará administración actual.

### 9.4 Historial e historias

- El historial integrado devolverá referencias, no contenido completo.
- La consulta local compondrá referencias solo de secciones legibles y filtrará antes de contar y paginar.
- Cada detalle volverá a autorizar su fuente.
- `patient_clinical_timeline` no se sincronizará como entidad editable.
- Las capturas no incluirán historias de versiones ni timeline; las historias completas se consultarán online.

## 10. Reglas funcionales de Etapa 3

### 10.1 Medicación declarada

- Nombre en texto libre, sin catálogo farmacológico.
- Fuente obligatoria: `patient`, `caregiver`, `other_professional` o `document`.
- Periodo con precisión parcial cuando se admita; dosis, frecuencia, prescriptor y vía no se inventarán.
- Revisar conservará fuente y registrará revisor del contexto.
- No se crearán relaciones obligatorias con receta ni inferencias de consumo, adherencia o interacción.

### 10.2 Planes de cuidados

- Un plan podrá ser preventivo: `conditionId` será opcional.
- Usará `active`, `suspended`, `closed` y `cancelled`; cerrado y cancelado serán terminales.
- Objetivos narrativos o medibles conservarán referencia, resultado esperado, unidad, plazo y medición relacionada cuando existan.
- `EvaluateCarePlanGoal` será independiente de actualizar el objetivo y de completar acciones. Su `note` opcional se conservará como `evaluationNote` requerido y anulable en la respuesta, la historia y la captura.
- Las acciones podrán vincularse a un objetivo del mismo plan.
- Las revisiones registrarán lo comunicado y no crearán otros hechos por deducción.

### 10.3 Informes, resultados y adjuntos

- Informes con fuente, fechas parciales, `reportKind=laboratory|imaging|pathology|other` y `reportStatus=preliminary|final`.
- Resultados `numeric` o `text`; numérico exigirá unidad y la referencia procederá del informe.
- Corregir un informe será distinto de editarlo y conservará historia y relación de resultados vigentes.
- Adjuntos privados con metadatos, tamaño y SHA-256; subir un archivo no acreditará su contenido.
- No habrá extracción automática, normalidad por defecto ni URL pública o `storageKey` expuesta.

### 10.4 Plantillas y registros

- La especialidad publicada es `dentistry`.
- Una plantilla tendrá campos tipados y versionados; una actualización publicará otra versión.
- Cada registro conservará `templateVersion`; una nueva versión no reescribirá registros anteriores ni rellenará campos ausentes.
- Retirar una plantilla no borrará versiones ni registros.
- No se creará un editor libre ni un almacén JSON clínico genérico fuera de los modelos contratados.

### 10.5 Odontología

- Piezas FDI de dos dígitos, cuadrantes 1–4 permanentes y 5–8 temporales, con dientes válidos por cuadrante.
- Superficie nula o uno de los valores contratados: `vestibular`, `palatina`, `lingual`, `mesial`, `distal`, `oclusal`, `incisal`, `cervical`.
- Hallazgos `healthy`, `caries`, `missing`, `filling`, `crown`, `fracture`, `other`, con nota opcional.
- Actuaciones `cleaning`, `filling`, `crown`, `extraction`, `other`, con estados `planned`/`performed`.
- Una actuación `performed` exigirá fecha y quedará vinculada a su hallazgo.
- Resolver conservará historia y no creará otros estados clínicos por deducción.

### 10.6 Series y crecimiento

- `/analytics/series` usará tomas válidas ordenadas por fecha del hecho; una corrección sustituirá el punto vigente sin duplicarlo. Aceptará `page`/`shows` y devolverá `total` además de `points`; filtrado, total y página seguirán el contrato común.
- `/analytics/growth` calculará edad en cada medición y seleccionará la referencia OMS aplicable por indicador, sexo, edad y método.
- Los indicadores objetivo son peso/edad, talla o longitud/edad, peso/talla o longitud e IMC/edad, dentro de la cobertura disponible.
- Percentil y puntuación z serán derivados identificados, no sustitutos de la medición ni diagnóstico.
- Fuera de rango, dato insuficiente o referencia inaplicable devolverá `limitExplanation`; no se extrapolará ni inventará una curva.
- Cambio de nacimiento o corrección recalculará en consulta; los derivados no se persistirán como hechos clínicos.
- El dataset OMS completo no está incorporado. El servidor usa fixtures oficiales verificados y esa limitación se mantendrá visible.

## 11. Capturas, delta, cursores y SSE

### 11.1 Activación segura

Mientras falte cualquier modelo, permiso, proyector o prueba requerida por el alcance seleccionado:

```json
{
  "includeClinical": false
}
```

El consumidor administrativo podrá actualizarse al nuevo bundle con ese valor sin descargar clínica. No se activará `includeClinical=true` por actualizar la revisión o copiar rutas.

La implementación actual usa `includeClinical=true` para el alcance anterior. Esto no acredita compatibilidad con el nuevo bundle: el plan de consumo deberá revisar esa activación antes de interoperar con las nuevas secciones.

Una vez completo el alcance seleccionado, la captura usará `includeClinical=true` y conservará `clinicalSections` devueltas por API. La activación será configuración controlada, no inferencia desde la interfaz.

### 11.2 Contenido de captura

- Solo secciones legibles y conjunto efectivo registrado.
- Los hechos clínicos no se filtrarán por ventana de citas.
- Etapas 1–2 conservan su contenido vigente y tomas válidas.
- Etapa 3 añade medicación vigente, planes con objetivos/acciones/revisiones, informes con resultados vigentes, metadatos permitidos de adjuntos, plantillas/registros y odontología.
- Cada plantilla requerida aparecerá con `entityKey={templateId,version}`, incluidas versiones retiradas necesarias para interpretar registros vigentes; una versión nueva no sustituirá la definición histórica aplicada.
- No incluirá historias completas, timeline, bytes de adjuntos, analítica derivada ni contenido del vademecum.
- Vista y `baseCursor` se instalarán juntos en SQLite, conservando Outbox e intenciones.
- No se mezclarán páginas o generaciones de capturas distintas.

### 11.3 Nuevas proyecciones

El bundle pasa de 25 a 37 proyecciones. Los doce modelos de estado añadidos son:

| Bloque | Modelos de estado |
|---|---|
| Medicación | `DeclaredMedicationResponse` |
| Planes | `CarePlanResponse`, `CarePlanGoalResponse`, `CarePlanActionResponse`, `CarePlanReviewResponse` |
| Informes | `DiagnosticReportResponse`, `DiagnosticReportResultResponse`, `ReportAttachmentResponse` |
| Especialidad | `SpecialtyTemplateResponse`, `SpecialtyRecordResponse` |
| Odontología | `DentalFindingResponse`, `DentalTreatmentResponse` |

Cada `entityType` seleccionará su modelo; no se inferirá por campos opcionales. El plan de implementación fijará la correspondencia exacta `entityType`→modelo→vista usando el contrato y las proyecciones reales, sin derivar entidades de tablas PostgreSQL.

- Cada grupo se aplicará completo y en la misma transacción que Inbox, vistas y cursor.
- Grupos vacíos con `hasMore=true` avanzarán sin inventar contenido.
- `upsert` instalará estado; `remove` retirará vista sin borrar intenciones ni historia remota.
- Correcciones publicarán versión actual y anulaciones `entered-in-error`.
- Cambios de permisos, secciones, ventana o época exigirán otra captura.

### 11.4 SSE

- `changes_available` solo despertará descarga desde el último cursor aplicado.
- El cursor del aviso no se instalará ni permitirá saltar al head.
- `access_revoked` detendrá el acceso afectado y conservará intenciones.
- Una caída de SSE no bloqueará lecturas locales ni creará operaciones nuevas.

## 12. Consultas remotas y adjuntos

Las rutas corrientes se consumirán cuando se necesite estado compartido actual, historia completa o detalle no descargado. Toda llamada:

- Usará token de dispositivo fuera de React.
- Revalidará cuenta, paciente, sección y permiso en servidor.
- No mantendrá un mutex SQLite durante HTTP.
- Conservará la última vista local si falla, marcada con cobertura/antigüedad cuando sea relevante.
- No sustituirá captura+delta para reconstruir SQLite.

Las historias usan sus rutas `/history`. Las plantillas se consultan bajo `A/specialty-templates`, con detalle e historia; los demás recursos siguen las rutas de OpenAPI.

Los bytes se descargarán mediante `GET A/patients/{patient_id}/report-attachments/{attachment_id}/content`:

- Exigirán `diagnosticReports` con lectura vigente y reautorización antes de entregar contenido.
- No viajarán en snapshot, delta, SSE ni resultados de otra entidad.
- No se esperará URL pública, firmada o `storageKey` en el modelo.
- El plan de implementación definirá almacenamiento local, límites, borrado y revocación sin afirmar borrado remoto de copias ya obtenidas.

Series y crecimiento serán consultas online. La falta de red no producirá curvas o resultados derivados fingidos; solo se mostrarán datos previamente obtenidos si un plan decide conservarlos con su procedencia y antigüedad.

### 12.1 Vademecum online

`A` equivale a `/v1/accounts/{account_id}`. El futuro consumidor usará exactamente estas cuatro rutas:

| Ruta | Resultado y consulta |
|---|---|
| `GET A/vademecum/products` | Página de productos; `q`, `monographId`, `page` y `shows`. |
| `GET A/vademecum/products/{registration_number}` | Producto por registro exacto dentro del release activo; el parámetro admite registros con `/` según OpenAPI. |
| `GET A/vademecum/monographs` | Página de monografías; `q`, `page` y `shows`. |
| `GET A/vademecum/monographs/{monograph_id}` | Monografía completa por ID textual exacto. |

Todas exigirán token API, usuario y pertenencia activos, cuenta activa y dispositivo registrado activo. Owner y assistant tendrán el mismo acceso; no habrá permiso clínico, paciente o acceso público. La autorización precederá a la existencia del catálogo y sus objetos.

- Los listados usarán `items`/`total`, `page` desde 1 y `shows=100`, máximo 500, con orden y filtros de OpenAPI.
- Toda respuesta incluirá `schemaVersion`, `registryCutoffDate`, `medicalNotice` y `sourceSha256`; productos y monografías conservarán fuentes, procedencia, revisión y resolución contratadas.
- El contenido pendiente de revisión se mostrará con esa condición. Las referencias extranjeras no se presentarán como registros venezolanos.
- Un objeto ausente devolverá 404 después de autorizar. Un catálogo sin release activo devolverá 503 controlado, no una página vacía; parámetros desconocidos o inválidos devolverán 422.
- Sin red o ante fallo se conservará el contexto de navegación y se mostrará indisponibilidad explícita. No se fabricarán resultados desde medicación local ni se presentará contenido antiguo sin una caché aprobada, que este contrato no define.
- No se buscará en mecanismo, posología, seguridad u otro texto clínico fuera de los campos contratados; tampoco se expondrá administración cruda de la fuente.
- La presentación no generará diagnóstico, dosis, interacción, alerta, prescripción, consumo ni adherencia para un paciente.

## 13. Conciliación local

- Estado aceptado, provisional local, recibo remoto y vista visible permanecerán separados.
- Cada escritura local y su Outbox se confirmarán en una transacción `IMMEDIATE`.
- La base será versión aceptada positiva o última operación local encadenada; perfil inicial usa versión 0.
- Un provisional se retirará solo con recibo aceptado y vista aceptada en la versión confirmada.
- Un recibo `accepted` sin delta no se presentará como vista actualizada.
- Versiones antiguas no retrocederán vistas aceptadas.
- Conflictos y rechazos conservarán ID, contenido, base y dependencias para revisión.
- Una corrección autorizada creará otra intención explícita; un resultado desconocido nunca se resolverá creando otra operación equivalente.
- Las operaciones con contenido clínico solo se mostrarán en «Por revisar» a usuarios con permiso suficiente. Diagnóstico no expondrá payloads ni bytes.

## 14. IPC, privacidad y presentación

Cada caso de uso tendrá un comando Tauri específico y permiso explícito. No existirá comando genérico para acciones arbitrarias, SQL o envoltorios remotos libres.

Los DTO:

- Usarán camelCase y `deny_unknown_fields`.
- Derivarán cuenta, actor y dispositivo de la sesión Rust.
- Representarán ausencia, `null` y valor sin ambigüedad.
- No incluirán tokens, `permissionEpoch`, huellas, SQL ni estado remoto crudo.
- Aplicarán permiso antes de devolver datos, totales, referencias o errores que revelen contenido.

React no recibirá secciones con nivel `none`; con `read` presentará solo lectura y con `read_write` acciones permitidas. Ocultar un botón no sustituirá Rust ni API.

- Logs, métricas, diagnóstico y errores no incluirán texto clínico, medicación, resultados, valores, filtros sensibles, cuerpos, bytes o cursores.
- La sincronización normal permanecerá invisible; problemas aparecerán en contexto y «Por revisar», restringidos por sección.
- Un dato no descargado se distinguirá de inexistente; una sección sin permiso no se presentará como vacía.
- «Guardado» confirmará persistencia local, no aceptación remota ni validez clínica compartida.
- Los datos clínicos no se incluirán en mensajes, Hub, micrositios, contenido público, terceros o analítica general.
- Antes de datos reales deberán resolverse cifrado, claves, bloqueo, copias seguras y revocación. La verificación inicial usará datos ficticios.

## 15. Errores y recuperación

| Respuesta o situación | Comportamiento requerido |
|---|---|
| `AUTHENTICATION_REQUIRED` | Revisar credencial/dispositivo; conservar IDs y contenido. |
| `PERMISSION_DENIED` | Detener acceso afectado; no reintentar como temporal; conservar intención. |
| `NOT_FOUND` | Tratar como inexistente o no visible; no enumerar objetos. |
| `VERSION_CONFLICT` | Leer estado actual y conservar intención para revisión. |
| `IDEMPOTENCY_CONFLICT` | Revisar registro local; el mismo ID tiene contenido distinto. |
| `INVALID_STATE_TRANSITION` / `NO_CHANGES` | Revisar acción y estado; no insistir. |
| `DEPENDENCY_FAILED` | Revisar dependencia; no bloquear operaciones independientes. |
| `CURSOR_EXPIRED` | Nueva captura con alcance vigente, conservando Outbox. |
| `SNAPSHOT_EXPIRED` / `SNAPSHOT_SCOPE_CHANGED` | Descartar derivado y capturar de nuevo. |
| `RESULT_EXPIRED` | Revisar estado actual antes de otra intención. |
| HTTP 413/422 | Corregir tamaño o estructura; un payload inválido puede ser rechazo individual con HTTP 200. |
| 503 / `retryable_failure` | Consultar o reintentar la misma identidad al recuperar dependencia. |
| Reinicio con envío desconocido | Recuperar resultado original antes de reintentar; no crear otro ID. |

## 16. Criterios de aceptación

La implementación solo se declarará completa cuando las comprobaciones aplicables tengan evidencia en el entorno indicado. Las pruebas del servidor no sustituyen las del escritorio; loopback no sustituye API real.

Los IDs usados por planes de Etapas 1–2 se conservan. Los criterios nuevos se añaden sin renumerarlos.

### 16.1 Contrato y regresión

| ID | Comprobación requerida |
|---|---|
| C01 | Manifiesto, cinco huellas, contrato 1, revisión y origen fijado son validados por pruebas del consumidor. |
| C02 | Las 42 acciones administrativas y 24 clínicas/de permisos anteriores mantienen fixtures y regresiones. |
| C03 | Los 25 `entityType` anteriores seleccionan modelos exactos; campos desconocidos y estados incorrectos se rechazan. |
| C04 | `AccessResponse`, `OperationState`, `SnapshotRequest` y `SnapshotResponse` soportan los campos nuevos sin perder compatibilidad. |
| C05 | La calidad y pruebas estándar del workspace pasan sobre la entrega correspondiente sin alterar el bundle. |
| C06 | Las 38 acciones nuevas coinciden con `payloadModels` y esquema aceptado; no existen `LinkReportAttachment` ni `clinicalAnalytics`. |
| C07 | Las 37 proyecciones seleccionan modelos exactos, incluidos metadatos de adjuntos sin bytes. |
| C08 | El bundle valida 117 rutas, 205 esquemas, 104 acciones, doce permisos y origen/huellas del nuevo corte. |
| C09 | `CorrectDiagnosticReport` exige resultados completos; estado/historia conservan `evaluationNote`, adjuntos incluyen `patientId`, series incluyen `total`/paginación y plantillas usan claves `{templateId,version}`. |

### 16.2 Permisos y privacidad

| ID | Comprobación requerida |
|---|---|
| P01 | `none` impide lectura, historias, totales, captura, delta, resultados y detalle sin filtrar en React. |
| P02 | `read` permite lecturas e historias, pero bloquea escrituras y recuperación de resultados de escritura. |
| P03 | `read_write` permite ciclo autorizado y API vuelve a validar. |
| P04 | Cambiar una sección incrementa membresía/época, invalida alcance anterior y exige captura nueva. |
| P05 | `SetMemberClinicalPermissions` solo funciona online como propietario. |
| P06 | Historial integrado filtra fuentes antes de total/página y cada detalle vuelve a autorizar. |
| P07 | Logs, diagnóstico y «Por revisar» no revelan contenido clínico a actores sin permiso. |
| P08 | Las cuatro secciones nuevas aplican `none/read/read_write` en Rust, captura, delta, recibos, IPC y presentación. |
| P09 | Adjuntos exigen lectura vigente antes de metadatos o bytes; no hay descarga por URL/ID sin autorización. |
| P10 | Series y crecimiento usan `measurements`; un recibo clínico histórico sin sección se deniega antes de leer resultado. |

### 16.3 Reglas clínicas

| ID | Comprobación requerida |
|---|---|
| F01 | Perfil ausente usa versión 0; sexo/fuente no se infieren y edad no es editable. |
| F02 | Fechas parciales conservan precisión. |
| F03 | Lista vacía, `none_known`, `unknown`, `refuted` y `entered-in-error` conservan significados distintos. |
| F04 | Atención puede existir sin cita y cita admite varias; acciones de cita no crean ni invalidan atención. |
| F05 | Nota y antecedente no crean condición, última visita ni otros hechos. |
| F06 | Nueva medición usa ID nuevo; corrección conserva ID y añade versión. |
| F07 | Los cinco tipos y unidades validan rangos técnicos sin alertas. |
| F08 | `administered_here` exige atención válida; `reported` no la finge. |
| F09 | Historial devuelve referencias y las historias online no se confunden con estado offline. |
| F10 | Medicación conserva fuente/precisión/revisión y no crea prescripción, consumo o adherencia. |
| F11 | Plan preventivo es válido; completar acción no evalúa objetivo; cierre/cancelación son terminales. |
| F12 | Informe corregido conserva historia y resultados vigentes sin duplicados; motivo y payload siguen esquema. |
| F13 | Adjunto conserva metadatos/huella y bytes solo por su vía; subir no extrae ni acredita contenido. |
| F14 | Nueva plantilla no reescribe registros anteriores ni rellena campos ausentes. |
| F15 | Odontología valida FDI, superficies, tipos, duplicados, resolución y fecha de actuación realizada. |
| F16 | Series no duplican correcciones; crecimiento identifica referencia/límites y no extrapola ni diagnostica. |

### 16.4 Offline y sincronización

| ID | Comprobación requerida |
|---|---|
| S01 | Con consumidor clínico incompleto, `includeClinical=false` no descarga clínica y administración sigue funcionando. |
| S02 | Con vertical completa, `includeClinical=true` instala solo secciones legibles fuera de ventana de citas y sin historias/timeline. |
| S03 | Captura/base y página/cursor se confirman atómicamente; reinicio no mezcla generaciones ni borra Outbox. |
| S04 | Grupos completos, duplicados, vacíos, `remove`, correcciones y anulaciones no retroceden versiones. |
| S05 | Escritura local+Outbox sobrevive sin red y tras reinicio; provisional se retira con recibo+vista confirmada. |
| S06 | Respuesta perdida recupera mismo resultado sin duplicar; reutilizar ID con otro contenido falla. |
| S07 | Dos dispositivos producen conflicto conservado; ningún último escritor gana sobrescribe clínica. |
| S08 | Revocación, cursor/captura vencidos, alcance cambiado y SSE caído fuerzan recuperación contractual. |
| S09 | Dependencias de atención provisional se conservan y respetan límite de ocho. |
| S10 | Los doce estados nuevos se proyectan por tipo, con metadatos de adjuntos y sin bytes/historias/analítica. |
| S11 | Operación de adjunto conserva `contentBase64`, tamaño y SHA-256 tras reinicio y respuesta perdida sin duplicar efecto. |
| S12 | Cambio de cualquiera de las doce secciones invalida alcance y evita mezclar vistas generacionales. |
| S13 | Sin red no se fingen historias, descargas, series o crecimiento; cobertura local queda explícita. |

### 16.5 Integración real de desarrollo

| ID | Comprobación requerida |
|---|---|
| R01 | Con Keycloak/PostgreSQL de desarrollo y datos ficticios, dos perfiles completan activación, captura, escritura, aceptación, descarga y reapertura. |
| R02 | Se comprueban `none`, `read` y `read_write` contra API real, incluidos captura, delta, SSE, duplicado y recuperación. |
| R03 | Casos reales de Etapas 1–2 y anulaciones/correcciones coinciden con API. |
| R04 | Límites no forzables quedan pendientes; ninguna prueba ignorada o entorno ausente cuenta como éxito. |
| R05 | Casos reales de cada bloque de Etapa 3 verifican operaciones, correcciones, permisos, sync y descarga de adjunto contra API de desarrollo. |
| R06 | Series/crecimiento contrastan referencias y límites disponibles sin declarar dataset OMS completo; S3 real se acredita aparte o queda pendiente explícito. |

### 16.6 Vademecum online

| ID | Comprobación requerida |
|---|---|
| V01 | Las cuatro rutas usan modelos OpenAPI exactos, autorización común de personal, búsqueda, filtros, orden y paginación; no existe permiso clínico nuevo. |
| V02 | Producto/monografía muestran contexto, aviso médico, corte, fuentes, procedencia, revisión y calidad de vínculo sin presentar contenido pendiente como aprobado. |
| V03 | 404, 422, 503 y falta de red tienen estados explícitos; ausencia de release no se presenta como catálogo vacío y no se inventa contenido offline. |
| V04 | No hay tablas, Outbox, captura, delta o caché local de vademecum; consultar no crea medicación, prescripción, alerta u otro hecho clínico. |
| V05 | El recorrido búsqueda→producto→monografía se comprueba contra API/OIDC de desarrollo antes de declarar integración real. |

La evidencia mínima incluirá comandos, resultados, calidad, contratos, loopback y pruebas reales opt-in. Producción, datos reales, saturación, copias/restauración y despliegue requerirán otra aceptación.

## 17. Condiciones de activación y planes derivados

La entrega podrá separar actualización administrativa, compatibilidad de Etapas 1–2, activación de Etapa 3 y consumo online de vademecum. No se declarará completo el alcance hasta que:

1. Las fuentes generales estén alineadas con Etapas 1–3.
2. Revisión, origen y huellas estén fijados y las regresiones anteriores pasen.
3. Las 104 acciones y 37 proyecciones estén soportadas según el alcance seleccionado.
4. Los doce permisos se apliquen en Rust, captura, delta, resultados, IPC y presentación.
5. Vistas, intenciones, proyectores y recuperación conserven trabajo local.
6. Historias, bytes y analítica online se distingan de la vista offline.
7. Matrices de permisos, reglas, sincronización y privacidad estén verificadas.
8. Las pruebas reales se ejecuten o queden pendientes explícitas que impidan aceptación final.
9. `includeClinical=true` se habilite para el nuevo alcance solo después de esas comprobaciones.
10. Vademecum tenga su propio plan de adaptador HTTP, comandos, presentación y verificación online, sin reutilizar la activación clínica ni añadir persistencia local.

Antes de implementar se deberá:

- Revisar y aprobar esta especificación.
- Crear planes pequeños y ordenados, separando actualización transversal, compatibilidad clínica, núcleo de Etapa 3, proyecciones/sincronización, adjuntos/analítica, vademecum online, IPC/UI y verificación real.
- Definir en cada plan migración, casos Rust, datos SQLite, contratos públicos, permisos Tauri, recuperación y evidencia.
- Mantener `includeClinical=false` en cualquier entrega intermedia que no complete el alcance clínico seleccionado.
- Resolver cifrado y custodia antes de datos reales.
- Diseñar las superficies de Etapa 3 después de alinear el Plan de Diseño; esta especificación no inventa su composición visual.

## 18. Trazabilidad resumida

| Cambio del nuevo corte | Secciones | Verificación principal |
|---|---|---|
| Revisión, origen y huellas | §3, §4 | C01, C08 |
| Correcciones y modelos actualizados | §4, §8, §10–§12 | C09 |
| Vademecum online | §5.4, §6, §12.1 | V01–V05 |
| Doce permisos y autorización | §6, §7, §14 | P01–P10 |
| 38 acciones de Etapa 3 | §8, §10 | C06, F10–F16 |
| Doce proyecciones nuevas | §6, §11 | C07, S10–S13 |
| `includeClinical` y `clinicalSections` | §11, §17 | S01–S03, P04 |
| Informes y adjuntos | §8.4, §10.3, §12 | F12–F13, P09, S11 |
| Plantillas y odontología | §8.5, §10.4–10.5 | F14–F15 |
| Series y crecimiento | §10.6, §12 | F16, P10, R06 |
| Recuperación e idempotencia | §8.6, §13, §15 | S05–S13, R01–R05 |
| Privacidad clínica | §7, §13, §14 | P01–P10, R02 |

Esta especificación termina cuando el comportamiento objetivo está demostrado en el escritorio. La existencia de rutas en API, una captura descargada o una pantalla aislada no constituye por sí sola esa evidencia.
