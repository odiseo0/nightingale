# Especificación del escritorio para Nightingale API v1.3

**Versión:** 0.1  
**Fecha:** 2026-11-16  
**Estado:** Borrador para revisión del usuario  
**Ámbito:** Alineación del consumidor Rust/SQLite con `api-v1.3` e incorporación de las etapas clínicas 1 y 2 al escritorio  
**Contrato remoto:** `contractVersion=1`, revisión de modelos `api-v1.3`

## 1. Propósito

Este documento define el comportamiento objetivo del repositorio `nightingale` para consumir la revisión `api-v1.3` de Nightingale API. Comprende dos resultados relacionados, pero activables de forma independiente:

1. Actualizar el consumidor administrativo y transversal existente desde la copia anterior `api-v1.1`, conservando los recorridos ya implementados.
2. Incorporar al escritorio una vertical clínica local-first para las etapas clínicas 1 y 2 del servidor, con acceso por sección, persistencia SQLite, operaciones offline, proyecciones, sincronización, IPC y pruebas.

La especificación sirve como fuente para revisar alcance, derivar planes de implementación y comprobar entregas. No acredita que el comportamiento objetivo ya exista, no autoriza por sí sola una tarea de desarrollo y no sustituye la revisión de cada plan derivado.

## 2. Lenguaje normativo

- **Deberá:** requisito obligatorio para declarar esta especificación implementada.
- **No deberá:** prohibición obligatoria.
- **Debería:** recomendación que solo podrá omitirse con una razón documentada en el plan afectado.
- **Podrá:** alternativa permitida que no cambia el resultado requerido.
- **Pendiente:** decisión que no puede darse por resuelta mediante implementación.

Las formas HTTP, los nombres de acciones, los campos, los enumerados y las reglas del servidor son obligatorios desde el contrato importado. Los nombres de componentes y vistas locales de este documento fijan responsabilidades del escritorio; no reproducen el esquema PostgreSQL del servidor.

## 3. Fuentes y precedencia

### 3.1 Fuente contractual fija

La referencia remota es la copia completa de [Nightingale API v1.3](../contracts/api-v1/nightingale-api.md), con corte 2026-11-16 y este origen verificable:

| Dato | Valor fijado |
|---|---|
| `contractVersion` | `1` |
| `modelRevision` | `api-v1.3` |
| `sourceHead` | `de3bbcbcca3f3d26a6ac27e071d8f226630f7eb3` |
| `sourceSha256` | `a575a52c4f692a24cdf526ecdbd3310fc05c4b9f6b99c416c2294d0e7968fddd` |
| Rutas OpenAPI | 78 |
| Esquemas HTTP | 127 |
| Acciones de escritura por lote | 66 |

Los artefactos normativos son:

- [OpenAPI](../contracts/api-v1/openapi.json) para rutas y modelos HTTP.
- [Modelos públicos](../contracts/api-v1/public-models.schema.json) para respuestas y proyecciones.
- [Operaciones aceptadas](../contracts/api-v1/accepted-operations.schema.json) para envoltorios y payloads.
- [Capacidades](../contracts/api-v1/capabilities.json) para acciones, acciones online y límites.
- [SSE](../contracts/api-v1/sse.schema.json) para avisos.
- [Manifiesto](../contracts/api-v1/manifest.json) para huellas y origen.
- [Ejemplos ficticios](../contracts/examples.json) para casos comprobados por el propietario del contrato.

Estos artefactos no se editarán en el escritorio. Una actualización llegará como exportación completa desde `nightingale-api`. El plan de consumo fijará revisión o huella y comprobará el manifiesto antes de cambiar modelos.

### 3.2 Fuentes del escritorio

- [Plan Maestro de Desarrollo](../master-plan.md).
- [Arquitectura técnica](../technical-architecture.md).
- [ADR del motor transversal](../decisions/desktop-core-engine.md).
- [Guía de sincronización](../technical/components/sync.md).
- Guías de [pacientes](../technical/components/patients.md), [agenda](../technical/components/scheduling.md) y [citas](../technical/components/appointments.md).
- [Plan Maestro de Diseño e Interfaz](../design-master-plan.md).

### 3.3 Reglas de precedencia

1. Para transporte, autorización y aceptación remota prevalecen el contrato fijo y los artefactos generados.
2. Para operación local, propiedad de componentes y presentación prevalecen las decisiones vigentes del escritorio.
3. Esta especificación define el objetivo nuevo del consumidor `api-v1.3`; no crea otra fuente de rutas o modelos remotos.
4. La SRS, el Plan Maestro y el Plan de Diseño todavía contienen exclusiones clínicas anteriores. El usuario seleccionó expresamente el alcance **API v1.3 completa, incluida la vertical clínica**, para esta especificación. Antes de implementarla deberán alinearse esas fuentes generales con esta decisión; no se mantendrá una divergencia implícita.
5. Si una forma nueva del servidor exige cambiar este documento, primero se recibirá la exportación completa y después se revisará el impacto en el escritorio.

## 4. Delta contractual desde `api-v1.1`

La comparación se realiza entre la copia fija anterior del escritorio y la revisión `api-v1.3`. No se presupone una copia local independiente de `api-v1.2`.

| Aspecto | `api-v1.1` | `api-v1.3` | Obligación del escritorio |
|---|---:|---:|---|
| Versión del contrato remoto | 1 | 1 | Conservar envoltorio y compatibilidad de contrato. |
| Revisión de modelos | `api-v1.1` | `api-v1.3` | Actualizar validación de capturas, fixtures y metadatos. |
| Rutas OpenAPI | 46 | 78 | Incorporar las 32 rutas clínicas y de permisos; ninguna ruta anterior fue retirada. |
| Esquemas HTTP | 70 | 127 | Incorporar los 57 esquemas nuevos y los cambios de alcance. |
| Acciones por lote | 42 | 66 | Conservar las 42 anteriores y añadir 24. |
| Acciones online | 10 | 11 | Añadir `SetMemberClinicalPermissions` como online-only. |
| `AccessResponse` | Sin permisos clínicos | `clinicalPermissions` requerido | Persistir y aplicar ocho niveles independientes. |
| `SnapshotRequest` | Ventana de citas | Añade `includeClinical=false` | Mantener `false` hasta completar el consumidor clínico. |
| `SnapshotResponse` | Sin secciones clínicas | Añade `clinicalSections` | Conservar el alcance efectivo de la captura. |
| `OperationState` | Estados administrativos | Añade permisos y estados clínicos | Deserializar también resultados de acciones clínicas y de permisos. |
| Proyecciones | 16 tipos | 25 tipos | Añadir nueve tipos clínicos; `MemberClinicalPermissionsResponse` es estado de operación, no otra proyección `membership`. |

No se eliminaron rutas, acciones, modelos o proyecciones anteriores. Los payloads de las 42 acciones administrativas existentes no cambiaron en la comparación estructural. Esto no elimina la obligación de ejecutar las regresiones del consumidor contra la nueva exportación.

## 5. Alcance funcional objetivo

### 5.1 Alineación transversal incluida

- Fijar la revisión `api-v1.3` en capturas, modelos de transporte, ejemplos y pruebas.
- Consumir `clinicalPermissions` dentro del acceso efectivo de cuenta.
- Soportar los nuevos valores de `OperationState` sin confundir estado de recibo con proyección sincronizable.
- Seleccionar explícitamente el alcance clínico de capturas y cursores.
- Conservar el comportamiento administrativo existente de cuentas, pacientes, contactos, servicios, agenda y citas.
- Incorporar la gestión online de permisos clínicos del asistente por parte del propietario.

### 5.2 Vertical clínica incluida

- Perfil clínico y sexo al nacer.
- Condiciones y alergias/intolerancias, con revisión de información por sección.
- Atenciones clínicas y última visita.
- Notas independientes o vinculadas a una atención.
- Mediciones y resumen de últimas tomas válidas.
- Vacunas.
- Antecedentes personales, familiares y otros.
- Historial clínico integrado por referencias.
- Historias por versión y cambios de fecha de nacimiento mediante las rutas contratadas.
- Lectura y escritura local permitida, sincronización y recuperación ante conflictos o pérdida de respuesta.

### 5.3 Exclusiones

Esta especificación no incorpora:

- Medicación, prescripción o récipes.
- Planes de cuidados.
- Laboratorio, imágenes, adjuntos o archivos médicos.
- Plantillas clínicas, catálogo de especialidades o codificación clínica automática.
- IMC, percentiles, curvas OMS, umbrales diagnósticos o alertas clínicas.
- Recomendaciones automatizadas, decisiones clínicas o analítica clínica.
- Micrositios, accesos del paciente, solicitudes o cualquier contrato del Patient Hub.
- Mensajería, WhatsApp, n8n, lista de espera o analítica operativa.
- Gestión pública de clínicas o nuevas funciones administrativas de varias sedes.
- Datos reales, despliegue de producción, saturación o acreditación de seguridad operativa.

Las entidades clínicas no se publicarán en el Hub, mensajes, búsquedas públicas, analítica o recursos de terceros.

## 6. Arquitectura y propiedad del escritorio

### 6.1 Componentes

| Componente | Responsabilidad objetivo | Límite |
|---|---|---|
| `identity` | Conservar la última autorización válida, `allowedActions`, `clinicalPermissions`, versión de membresía y `permissionEpoch`. | No concede permisos por rol ni aplica defaults remotos por cuenta propia. |
| `sync` | Transporte, Outbox, recibos, capturas, delta, cursores, SSE y composición atómica de proyectores. | No decide reglas clínicas ni filtra contenido por conjetura. |
| `patients` | Identidad y datos administrativos del paciente, documentos y contactos. | No almacena contenido clínico en sus vistas administrativas. |
| `appointments` | Ciclo administrativo de citas e historia. | Completar una cita no crea una atención clínica. |
| `clinical_records` | Dominio clínico, casos de uso, vistas aceptadas, intenciones, consultas, proyecciones y comandos de las ocho secciones. | No posee ficha administrativa, citas, permisos de cuenta ni aceptación remota. |
| React | Presentar las secciones permitidas, formularios y resultados mediante clientes Tauri tipados. | No decide permisos, versiones, validez clínica, última visita ni transiciones. |

Se creará un componente `clinical_records` cohesivo para evitar que las relaciones entre atenciones, notas, mediciones, vacunas y antecedentes obliguen a compartir tablas entre componentes. Sus límites internos podrán separar módulos por sección, pero tendrán un único propietario de persistencia y proyección.

### 6.2 Independencia de hechos administrativos y clínicos

- Una cita y una atención son entidades distintas.
- Una atención podrá existir sin cita y una cita podrá tener varias atenciones.
- `CompleteAppointment` y `MarkAppointmentNoShow` no crearán atenciones.
- Cancelar una cita no invalidará una atención ya registrada.
- Una nota no creará condición, atención, diagnóstico, tratamiento o última visita.
- Un antecedente familiar no se convertirá en condición del paciente.
- Una vacuna no creará alergias automáticamente.
- Ningún texto libre se interpretará para producir codificación, recomendación o efecto clínico automático.

### 6.3 Datos locales requeridos

El componente mantendrá vistas aceptadas separadas de intenciones locales. Como mínimo, el diseño lógico incluirá:

| Vista o registro local | Contenido |
|---|---|
| `clinical_profile_view` | Perfil actual por paciente, incluida la representación ausente con versión 0 cuando corresponda. |
| `clinical_condition_view` | Condiciones actuales y estado de validez. |
| `clinical_section_review_view` | Revisión por `{patientId,section}` para condiciones y alergias. |
| `clinical_allergy_view` | Alergias/intolerancias actuales y estado de validez. |
| `clinical_encounter_view` | Atenciones válidas o anuladas recibidas por delta. |
| `clinical_note_view` | Notas actuales y vínculo opcional con atención. |
| `clinical_measurement_view` | Series actuales de mediciones por paciente y tipo. |
| `clinical_immunization_view` | Vacunas actuales, fuente, precisión y vínculo con atención. |
| `clinical_antecedent_view` | Antecedentes actuales, categoría y relación declarada. |
| `clinical_local` | Intenciones provisionales, acción, entidad, base, dependencias y payload contractual. |

Todas las filas tendrán ámbito de cuenta, usuario y dispositivo. Las vistas aceptadas no tendrán cascadas que eliminen intenciones. `remove` y `reset` retirarán únicamente vistas del ámbito indicado y conservarán Outbox, conflictos, rechazos y recibos.

El identificador de migración se reservará en el plan de implementación después de comprobar las migraciones existentes; esta especificación no reasigna números históricos.

## 7. Acceso y permisos clínicos

### 7.1 Modelo efectivo

`AccessResponse.clinicalPermissions` contiene ocho niveles independientes:

| Sección de permiso | `ClinicalSection` de captura | Cobertura |
|---|---|---|
| `clinicalProfile` | `profile` | Perfil y cambios de nacimiento. |
| `conditions` | `conditions` | Condiciones y revisión de su sección. |
| `allergies` | `allergies` | Alergias y revisión de su sección. |
| `encounters` | `encounters` | Atenciones y última visita. |
| `notes` | `notes` | Notas. |
| `measurements` | `measurements` | Mediciones y resumen. |
| `immunizations` | `immunizations` | Vacunas. |
| `antecedents` | `antecedents` | Antecedentes. |

Cada nivel será `none`, `read` o `read_write`:

- `none`: no permitirá lecturas locales o remotas, historias, resúmenes, captura, delta, resultados ni contenido clínico de esa sección.
- `read`: permitirá lecturas e historias; no creará escrituras ni recuperará resultados de escritura de esa sección.
- `read_write`: permitirá lectura, intenciones y recuperación autorizada de resultados.

El propietario tiene acceso completo. El contrato establece `read_write` como default para asistentes existentes y nuevos, y para clientes antiguos que omitan las cinco secciones de Etapa 2. El escritorio no calculará esos defaults: consumirá el acceso efectivo ya resuelto por API. Tampoco deducirá permiso clínico desde `owner`, `assistant` o `allowedActions`.

### 7.2 Trabajo offline

- La última versión válida de permisos regirá la lectura y escritura local permitida.
- Una sección que cambia a `none` dejará de mostrarse cuando el dispositivo reciba esa autorización; no se conservará una excepción local para seguir leyéndola.
- Una intención creada con `read_write` podrá ser rechazada si al aceptarla el permiso vigente es `read` o `none`.
- El escritorio conservará la intención rechazada para revisión autorizada, sin atribuirla a otra persona ni exponer su contenido a quien ya no tenga permiso.
- La fecha del cliente no acredita permiso anterior ni orden de commit.

### 7.3 Administración de permisos

`SetMemberClinicalPermissions`:

- Será exclusiva del propietario y online-only.
- No se registrará como intención offline.
- Usará la versión de membresía esperada y el payload `ClinicalPermissionsPayload` exacto.
- Actualizará versión de membresía y `permissionEpoch` cuando API la acepte.
- Exigirá nueva captura porque cambia el alcance firmado del cursor.
- Podrá cerrar el SSE del alcance anterior; el cliente no reutilizará ese cursor como si conservara permisos.

La lectura administrativa usa `GET A/members/{user_id}/clinical-permissions`. Su respuesta `MemberClinicalPermissionsResponse` también podrá aparecer como `OperationState`; no se creará una proyección `membership` adicional ni se confundirá con `AccessResponse` propio.

## 8. Operaciones y catálogo clínico

Todas las escrituras clínicas, salvo la administración online de permisos, podrán registrarse localmente con el permiso vigente. Usarán UUIDv7 del cliente, `expectedVersion=0` al crear y una versión positiva o base local encadenada al modificar.

| Área | Acciones nuevas | Clave y regla de versión |
|---|---|---|
| Permisos | `SetMemberClinicalPermissions` | UUID de usuario miembro; propietario, online, versión de membresía. |
| Perfil | `SetPatientSexAtBirth` | UUID de paciente; versión de perfil, inicial 0 si está ausente. |
| Condiciones | `CreatePatientCondition`, `UpdatePatientCondition`, `InvalidatePatientCondition` | UUID de condición; creación, patch o anulación terminal. |
| Revisión | `SetPatientClinicalSectionReview` | UUID de paciente; `section=conditions|allergies`; versión de revisión. La proyección sí usa `{patientId,section}`. |
| Alergias | `CreatePatientAllergyIntolerance`, `UpdatePatientAllergyIntolerance`, `InvalidatePatientAllergyIntolerance` | UUID de alergia; creación, patch o anulación terminal. |
| Atenciones | `CreatePatientEncounter`, `UpdatePatientEncounter`, `InvalidatePatientEncounter` | UUID de atención; sin ciclo de cierre o firma. |
| Notas | `CreatePatientNote`, `UpdatePatientNote`, `InvalidatePatientNote` | UUID de nota; cuerpo obligatorio al crear. |
| Mediciones | `RecordPatientMeasurement`, `CorrectPatientMeasurement`, `InvalidatePatientMeasurement` | UUID de toma; nueva toma y corrección son operaciones distintas. |
| Vacunas | `RecordPatientImmunization`, `UpdatePatientImmunization`, `InvalidatePatientImmunization` | UUID de vacuna; fuente y precisión conservadas. |
| Antecedentes | `CreatePatientAntecedent`, `UpdatePatientAntecedent`, `InvalidatePatientAntecedent` | UUID de antecedente; relato sin efectos automáticos. |

Los 24 payloads se validarán contra `accepted-operations.schema.json` y contra `payloadModels` de `capabilities.json`. No se aceptarán campos desconocidos, acciones renombradas ni un payload clínico genérico.

### 8.1 Patches, correcciones y anulaciones

- Un patch tendrá al menos un campo; ausencia conserva y `null` solo retira valores anulables.
- Un cambio sin diferencia producirá `NO_CHANGES`, sin nueva versión ni intención local redundante.
- `correctionReason` será opcional donde el modelo lo admita; no se exigirá un motivo que el contrato no requiere.
- `refuted` no equivaldrá a `entered-in-error`.
- La anulación por error será terminal y conservará historia en API.
- Corregir una medición conservará el mismo ID y añadirá versión; registrar otra toma usará un ID nuevo.
- No se convertirá una corrección en una segunda medición vigente.

### 8.2 Dependencias e idempotencia

- Las referencias provisionales encadenables se declararán en `dependsOn`, hasta ocho IDs, sin duplicados ni ciclos.
- Una vacuna `administered_here` que dependa de una atención local conservará esa dependencia.
- Una nota, medición, vacuna o antecedente vinculado a una atención provisional conservará la dependencia correspondiente.
- La clave idempotente seguirá siendo `(accountId, actorUserId, operationId)`.
- Ante timeout, caída o respuesta perdida se consultará o reintentará exactamente la misma operación.
- Reutilizar el ID con otro payload, acción, versión, dependencia o tiempo local producirá `IDEMPOTENCY_CONFLICT`.
- Un duplicado no eludirá permisos clínicos vigentes ni convertirá un rechazo previo en éxito.
- `RESULT_EXPIRED` exigirá revisar el estado actual antes de crear otra intención.

## 9. Reglas funcionales clínicas

### 9.1 Perfil y datos de referencia

- `sexAtBirth` será opcional y conservará su fuente; no se inferirá de nombre, documento o género.
- La edad se calculará desde el nacimiento y la fecha del hecho; no será un campo editable.
- Un perfil ausente devolverá versión 0 sin crear una escritura remota.
- Las fechas históricas aceptarán `YYYY`, `YYYY-MM` o `YYYY-MM-DD` y conservarán su precisión. No se completará un mes o día ficticio.
- Los cambios de nacimiento se consultarán por su ruta y permiso; no se inventará una proyección sincronizable para `PatientBirthDateChangeResponse`.

### 9.2 Condiciones, alergias y revisión de información

- Condiciones y alergias usarán texto libre, fuente, estado clínico y estado de verificación separados.
- Una lista vacía no significará «sin condiciones» o «sin alergias».
- La revisión distinguirá `not_recorded`, `not_asked`, `unknown`, `none_known` y `has_entries`.
- El cliente solo enviará los valores permitidos por `SetPatientClinicalSectionReviewPayload`; `not_recorded` y las derivaciones del servidor no se fabricarán como una acción distinta.
- Crear el primer registro pertinente derivará `has_entries`; retirar el último derivará `unknown`.
- Las listas excluirán `entered-in-error` salvo filtro explícito autorizado.

### 9.3 Atenciones y última visita

- Registrar una atención afirmará que ocurrió; no existirán estados de planificación, firma o cierre.
- `attendingProfessionalId` será obligatorio al crear. Cita, asistente, contenido clínico y tiempos adicionales respetarán la nulabilidad del esquema.
- `capturedAtLocal` será evidencia de captura y no sustituirá `occurredAt` ni permisos.
- La última visita será el `occurredAt` de la última atención válida de esa cuenta/paciente.
- La consulta local derivará última visita únicamente de atenciones aceptadas válidas disponibles y separará cualquier intención provisional. No la presentará como la respuesta remota vigente si hay operaciones sin resolver.
- `GET .../last-visit` será la consulta remota autorizada cuando se requiera el estado compartido actual.

### 9.4 Notas y antecedentes

- Una nota podrá existir sin atención y su cuerpo será obligatorio al crear.
- Las ediciones conservarán historia sin exigir motivo adicional.
- Los antecedentes usarán `personal`, `family` u `other`.
- `family` exigirá `relatedPersonDescription`; ese relato no se atribuirá como condición del paciente.

### 9.5 Mediciones

| `kind` | Forma | Unidad fija | Rango técnico de captura |
|---|---|---|---|
| `weight` | `value` | `kg` | 0,01–1000 |
| `temperature` | `value` | `Cel` | 20–45 |
| `oxygen_saturation` | `value` | `%` | 0–100 |
| `heart_rate` | `value` | `/min` | 1–300 |
| `blood_pressure` | `systolicValue` y/o `diastolicValue` | `mm[Hg]` | 20–300 por componente presente |

- Para presión, al menos un componente será obligatorio y `value` será nulo.
- Para los demás tipos, `value` será obligatorio y ambos componentes de presión serán nulos.
- No se admitirán unidades alternativas ni se inventará cero para un dato ausente.
- Las series se ordenarán por `measuredAt`, no por fecha de carga.
- El resumen seleccionará la última toma válida por tipo.
- `ageYears`, `ageAsOf` y `patientVersion` se derivarán del nacimiento en la fecha local de la toma; sin nacimiento, la edad será nula.
- Los rangos son límites técnicos de captura, no umbrales clínicos ni alertas. No se calculará IMC ni percentil.

### 9.6 Vacunas

- `recordKind` será `administered_here`, `reported` o `unknown`.
- `administered_here` exigirá una atención válida de la misma ficha.
- Una declaración histórica no acreditará administración actual.
- Producto, dosis, lote, vía, sitio, lugar y administrador serán opcionales según el esquema.
- No se exigirá catálogo externo, calendario, recomendación o aviso.

### 9.7 Historial integrado e historias por versión

- El historial integrado devolverá referencias, tiempos, precisión, versión y estado; no incluirá cuerpo, sustancia, nombre ni valores.
- La consulta local compondrá referencias solo de las secciones legibles y aplicará ese filtro antes de contar y paginar.
- El detalle se obtendrá de su fuente y volverá a autorizar esa sección.
- `patient_clinical_timeline` es una proyección interna del servidor: no se sincronizará como entidad ni se editará.
- Las capturas no incluyen historias de versiones ni timeline. Las historias completas se consultarán online mediante las rutas `/history` contratadas.
- El modo offline mostrará el estado actual descargado y las operaciones locales separadas; no afirmará disponer de una historia completa que no fue descargada.

## 10. Capturas, delta, cursores y SSE

### 10.1 Activación segura del alcance clínico

Mientras falte cualquier modelo, proyector, protección de permiso o prueba requerida por esta especificación:

```json
{
  "includeClinical": false
}
```

El consumidor administrativo podrá actualizarse a `api-v1.3` con ese valor sin descargar datos clínicos. No se activará `includeClinical=true` como consecuencia de actualizar la revisión o añadir rutas.

Una vez completa la vertical, la captura clínica usará `includeClinical=true` y conservará `clinicalSections` devueltas por API. La activación se hará por configuración controlada del consumidor, no por inferir permisos desde la interfaz.

### 10.2 Contenido de la captura

- La captura incluirá solo secciones legibles y registrará su conjunto efectivo.
- Los hechos clínicos no se filtrarán por la ventana de citas.
- Incluirá atenciones válidas, versiones actuales válidas de notas/antecedentes, todas las tomas válidas, vacunas válidas y datos de referencia clínica.
- No incluirá entradas `entered-in-error`, historias de versiones, timeline ni adjuntos.
- Vista y `baseCursor` se instalarán juntos en una transacción SQLite, conservando Outbox e intenciones.
- No se mezclarán páginas o generaciones de capturas distintas.
- La captura seguirá teniendo un TTL de 15 minutos y cada página revalidará acceso y época.

### 10.3 Delta

Las nueve proyecciones clínicas se mapearán explícitamente:

| `entityType` | Modelo de `state` | Vista local propietaria |
|---|---|---|
| `patient_clinical_profile` | `ClinicalProfileResponse` | `clinical_profile_view` |
| `patient_condition` | `PatientConditionResponse` | `clinical_condition_view` |
| `patient_clinical_section_review` | `ClinicalSectionReviewResponse` | `clinical_section_review_view` |
| `patient_allergy_intolerance` | `PatientAllergyIntoleranceResponse` | `clinical_allergy_view` |
| `clinical_encounter` | `PatientEncounterResponse` | `clinical_encounter_view` |
| `patient_note` | `PatientNoteResponse` | `clinical_note_view` |
| `patient_measurement` | `PatientMeasurementResponse` | `clinical_measurement_view` |
| `patient_immunization` | `PatientImmunizationResponse` | `clinical_immunization_view` |
| `patient_antecedent` | `PatientAntecedentResponse` | `clinical_antecedent_view` |

- Cada `entityType` seleccionará su modelo; no se inferirá por campos opcionales.
- Los nueve tipos nuevos se añadirán al adaptador de transporte y a `DesktopProjector` mediante el proyector clínico.
- Cada grupo se aplicará completo y en la misma transacción que Inbox, vistas y cursor de la página.
- Los grupos vacíos con `hasMore=true` avanzarán el cursor sin inventar contenido.
- `upsert` instalará el estado recibido; `remove` retirará la vista sin borrar intenciones ni historia remota.
- Una corrección publicará la versión actual; una anulación publicará `entered-in-error`.
- Una entrada anulada dejará de aparecer en listas ordinarias y desaparecerá de una captura posterior, sin borrar su historia funcional en API.
- Un cambio de permisos, secciones, ventana o época exigirá otra captura. El cursor HMAC liga esos ámbitos y no se reescribirá localmente.

### 10.4 SSE

- `changes_available` solo despertará una descarga desde el último cursor aplicado.
- El cursor del aviso no se instalará como cursor aplicado ni permitirá saltar al head.
- `access_revoked` detendrá el acceso afectado y conservará intenciones.
- Una caída de SSE no bloqueará lecturas locales ni se compensará creando operaciones nuevas.

## 11. Conciliación local

- El estado aceptado, el provisional local, el recibo remoto y la vista visible permanecerán separados.
- Cada escritura local y su Outbox se confirmarán en una transacción `IMMEDIATE`.
- La base será una versión aceptada positiva o la última operación local encadenada; el perfil inicial usará versión 0.
- Un provisional se retirará solo cuando exista recibo aceptado y la vista aceptada correspondiente alcance la versión confirmada.
- Un recibo `accepted` sin delta no se presentará como vista completamente actualizada.
- Versiones antiguas no retrocederán vistas aceptadas.
- Conflictos y rechazos conservarán ID, contenido, base y dependencias para revisión.
- Una corrección autorizada creará otra intención explícita; un resultado desconocido nunca se resolverá creando otra operación equivalente.
- Las operaciones con contenido clínico solo se mostrarán en «Por revisar» a usuarios con permiso suficiente sobre esa sección. Diagnóstico no expondrá sus payloads.

## 12. Consultas remotas e IPC

### 12.1 Consultas remotas

Las rutas clínicas se consumirán cuando se necesite estado compartido actual, historia completa o un detalle no descargado. Toda llamada:

- Usará el token de dispositivo fuera de React.
- Revalidará cuenta, paciente, sección y permiso en servidor.
- No se convertirá en una escritura o captura por deducción.
- No mantendrá un mutex SQLite durante HTTP.
- Conservará la última vista local si falla, marcada con su cobertura/antigüedad cuando sea relevante.

Las listas corrientes no se usarán como sustituto de captura+delta para reconstruir SQLite.

### 12.2 Comandos Tauri

Cada caso de uso tendrá un comando específico y un permiso Tauri explícito. No existirá un comando genérico para ejecutar acciones arbitrarias, SQL o envoltorios remotos libres.

Los DTO:

- Usarán camelCase y `deny_unknown_fields`.
- Derivarán cuenta, actor y dispositivo de la sesión Rust.
- Representarán ausencia, `null` y valor de forma inequívoca.
- Usarán base aceptada o local sin permitir versiones ambiguas.
- No incluirán tokens, `permissionEpoch`, huellas, SQL ni estado remoto crudo.
- Aplicarán el permiso de sección antes de devolver datos, totales, referencias o errores que revelen contenido.

React no recibirá secciones con nivel `none`; con `read` presentará solo lectura y con `read_write` las acciones permitidas. Ocultar un botón no sustituirá la comprobación Rust ni la revalidación de API.

## 13. Privacidad, auditoría y presentación

- Los datos clínicos tendrán la misma protección de ámbito cuenta/usuario/dispositivo que el resto del escritorio y controles adicionales por sección.
- Logs, métricas, diagnóstico y errores no incluirán notas, motivos, sustancias, valores, texto libre, filtros sensibles, cuerpos o cursores.
- La auditoría remota se regirá por API: lecturas y escrituras clínicas dejan evidencia sin contenido clínico. Si API no puede persistir esa evidencia, no entrega los datos.
- La interfaz no mostrará payloads clínicos en el centro técnico de sincronización.
- La sincronización normal permanecerá invisible. Los problemas que exijan intervención aparecerán en contexto y «Por revisar», con acceso restringido por sección.
- Un dato no descargado se distinguirá de un dato inexistente; una sección sin permiso no se presentará como sección vacía.
- «Guardado» confirmará persistencia local, no aceptación remota ni validez clínica compartida.
- Los datos clínicos no se incluirán en mensajes, Hub, micrositios, contenido público, recursos de terceros o analítica.
- Antes de datos reales deberán estar resueltos cifrado de SQLite, custodia de claves, bloqueo, copias seguras y tratamiento de revocación. Esta especificación usa únicamente datos ficticios para su verificación inicial.

## 14. Errores y recuperación

| Respuesta o situación | Comportamiento requerido |
|---|---|
| `AUTHENTICATION_REQUIRED` | Revisar credencial/dispositivo; conservar IDs y contenido de operaciones. |
| `PERMISSION_DENIED` | Detener el acceso afectado; no reintentar como si fuera temporal; conservar intención para revisión autorizada. |
| `NOT_FOUND` | Tratarlo como inexistente o no visible; no inferir existencia ni probar IDs para enumerar pacientes. |
| `VERSION_CONFLICT` | Leer estado autorizado actual y conservar la intención para revisión; no forzar escritura. |
| `IDEMPOTENCY_CONFLICT` | Revisar el registro local; el mismo ID tiene contenido distinto. |
| `INVALID_STATE_TRANSITION` / `NO_CHANGES` | Revisar acción y estado; no insistir para crear otra versión. |
| `DEPENDENCY_FAILED` | Revisar la dependencia; no bloquear operaciones independientes. |
| `CURSOR_EXPIRED` | Nueva captura con el alcance vigente, conservando Outbox e intenciones. |
| `SNAPSHOT_EXPIRED` / `SNAPSHOT_SCOPE_CHANGED` | Descartar el derivado y capturar de nuevo; no mezclar alcances. |
| `RESULT_EXPIRED` | Revisar estado actual antes de cualquier intención nueva. |
| HTTP 413/422 | Corregir tamaño o estructura; un payload inválido puede ser rechazo individual con HTTP 200. |
| 503 / `retryable_failure` | Consultar o reintentar la misma identidad al recuperar la dependencia. |
| Reinicio con envío desconocido | Recuperar el resultado original antes de cualquier reintento; no crear otro ID. |

## 15. Criterios de aceptación

La implementación de esta especificación solo se declarará completa cuando las comprobaciones aplicables tengan evidencia en el entorno indicado. Las pruebas del servidor no sustituyen las del escritorio; loopback no sustituye API real; una prueba real de Citas no se hereda como prueba clínica.

### 15.1 Contrato y regresión

| ID | Comprobación requerida |
|---|---|
| C01 | Manifiesto, cinco huellas, `contractVersion=1`, `modelRevision=api-v1.3` y origen fijado son validados por las pruebas del consumidor. |
| C02 | Las 42 acciones administrativas anteriores mantienen fixtures y regresiones; las 24 nuevas coinciden con `payloadModels` y el esquema aceptado. |
| C03 | Los 25 `entityType` seleccionan modelos exactos; campos desconocidos y estados incorrectos se rechazan de forma controlada. |
| C04 | `AccessResponse`, `OperationState`, `SnapshotRequest` y `SnapshotResponse` soportan los campos nuevos sin perder compatibilidad administrativa. |
| C05 | La calidad y las pruebas estándar del workspace pasan sobre la entrega final; los cambios de fixtures no alteran el bundle importado. |

### 15.2 Permisos y privacidad

| ID | Comprobación requerida |
|---|---|
| P01 | `none` impide lectura, historias, totales, captura, delta, resultados y detalle de la sección, sin filtrar contenido en React. |
| P02 | `read` permite lecturas e historias, pero bloquea escrituras y recuperación de resultados de escritura. |
| P03 | `read_write` permite el ciclo completo autorizado y API vuelve a validarlo al aceptar. |
| P04 | Cambiar una sección incrementa membresía/época, cierra o invalida el alcance anterior y exige captura nueva sin mezclar generaciones. |
| P05 | `SetMemberClinicalPermissions` solo funciona online como propietario; no existe recorrido offline ni auto-restauración. |
| P06 | Historial integrado filtra fuentes antes de total/página y cada detalle vuelve a autorizar; no hay filtrado posterior en la interfaz. |
| P07 | Logs, auditoría local visible, diagnóstico y «Por revisar» no revelan contenido clínico a actores sin permiso. |

### 15.3 Reglas clínicas

| ID | Comprobación requerida |
|---|---|
| F01 | Perfil ausente usa versión 0; sexo/fuente no se infieren y edad no se persiste como campo editable. |
| F02 | Fechas parciales conservan precisión; no se inventan mes o día. |
| F03 | Lista vacía, `none_known`, `unknown`, `refuted` y `entered-in-error` conservan significados distintos; altas/retiradas derivan revisión según API. |
| F04 | Una atención puede existir sin cita y una cita admite varias; completar/cancelar/ausentar cita no crea ni invalida atención. |
| F05 | Nota y antecedente no crean condición, última visita ni otros hechos; antecedente familiar conserva persona relacionada. |
| F06 | Nueva medición usa ID nuevo; corrección conserva ID y añade versión; serie y resumen usan `measuredAt` y validez. |
| F07 | Los cinco tipos y unidades validan componentes/rangos técnicos sin producir alertas, IMC o percentiles. |
| F08 | `administered_here` exige atención válida de la misma ficha; `reported` no la finge; no se crean alergias automáticas. |
| F09 | Historial integrado devuelve referencias sin contenido y las historias online no se confunden con el estado actual disponible offline. |

### 15.4 Offline y sincronización

| ID | Comprobación requerida |
|---|---|
| S01 | Con consumidor clínico incompleto, `includeClinical=false` no descarga entidades clínicas y la administración sigue funcionando. |
| S02 | Con la vertical completa, `includeClinical=true` instala solo `clinicalSections` legibles, fuera de la ventana de citas y sin historias/timeline. |
| S03 | Captura/base y página/cursor se confirman atómicamente; reinicio a mitad no mezcla generaciones ni borra Outbox. |
| S04 | Grupos completos, duplicados, grupos vacíos, `remove`, correcciones y anulaciones se procesan sin retroceder versiones. |
| S05 | Escritura local+Outbox sobrevive sin red y tras reinicio; provisionales se retiran solo con recibo aceptado+vista confirmada. |
| S06 | Respuesta perdida tras commit remoto recupera el mismo resultado sin duplicar efectos; reutilizar ID con otro contenido falla. |
| S07 | Dos dispositivos que editan la misma entidad producen conflicto conservado; ningún último escritor gana sobrescribe contenido clínico. |
| S08 | Revocación, cursor/captura vencidos, alcance cambiado y SSE caído conservan trabajo y fuerzan la recuperación contractual. |
| S09 | Las dependencias de atención provisional con nota/medición/vacuna/antecedente se conservan y respetan el límite de ocho. |

### 15.5 Integración real de desarrollo

| ID | Comprobación requerida |
|---|---|
| R01 | Con Keycloak/PostgreSQL de desarrollo y datos ficticios, dos perfiles/dispositivos completan activación, captura clínica, escritura, aceptación, descarga y reapertura. |
| R02 | Se comprueban al menos `none`, `read` y `read_write` contra API real, incluidos captura, delta, SSE, duplicado y recuperación de resultado. |
| R03 | Se ejecutan casos reales representativos de cada sección y sus anulaciones/correcciones; los resultados y vistas coinciden con API. |
| R04 | Los límites que el entorno no permita forzar quedan escritos como pendientes. Ninguna prueba ignorada o entorno ausente se registra como éxito. |

La evidencia mínima incluirá comandos, resultados, revisión de calidad, pruebas de contrato, integración loopback y pruebas reales opt-in. Producción, datos reales, saturación, copias/restauración y despliegue requerirán otra aceptación.

## 16. Condiciones de activación y entrega

La entrega podrá separar la actualización administrativa de la activación clínica, pero no declarará completa la vertical hasta que se cumplan estas condiciones:

1. Fuentes generales del producto alineadas con el alcance clínico aprobado.
2. Revisión `api-v1.3` fijada y regresiones administrativas correctas.
3. Modelos y 24 acciones soportados contractualmente.
4. Permisos de ocho secciones aplicados en Rust, captura, delta, resultados, IPC y presentación.
5. Vistas, intenciones, proyectores y recuperación implementados sin pérdida de trabajo local.
6. Historial y consultas remotas distinguidos de la vista offline disponible.
7. Matrices de permisos, reglas, sincronización y privacidad verificadas.
8. Pruebas reales de desarrollo ejecutadas o pendientes explícitas que impidan declarar la aceptación final.
9. `includeClinical=true` habilitado solo después de las comprobaciones anteriores.

## 17. Decisiones previas a los planes derivados

Las formas del contrato remoto no están abiertas. Antes de implementar se deberá:

- Revisar y aprobar esta especificación.
- Actualizar SRS, Plan Maestro, arquitectura y Plan de Diseño para retirar o delimitar las exclusiones clínicas anteriores sin borrar su historial.
- Crear los planes pequeños y ordenados conforme al flujo del proyecto, separando al menos actualización transversal, núcleo clínico, proyecciones/sincronización, IPC/UI y verificación real.
- Definir en cada plan migración, casos de uso Rust, datos SQLite, contratos públicos, permisos Tauri, recuperación y evidencia.
- Mantener `includeClinical=false` en cualquier entrega intermedia que no complete todo el alcance clínico seleccionado.
- Resolver cifrado y custodia antes de introducir datos reales.

La experiencia visual detallada de las superficies clínicas se diseñará después de alinear el Plan de Diseño; esta especificación fija semántica, permisos y límites, no una composición visual inventada.

## 18. Trazabilidad resumida

| Cambio API v1.3 | Secciones de esta especificación | Verificación principal |
|---|---|---|
| Revisión y origen del bundle | §3, §4 | C01–C05 |
| `clinicalPermissions` y acción online | §6, §7, §12 | P01–P05 |
| 23 acciones clínicas de paciente | §8, §9 | F01–F09, S05–S09 |
| Nuevos estados de operación | §4, §7, §8 | C02–C04, P02–P03 |
| Nueve proyecciones clínicas | §6, §10 | C03, S02–S04 |
| `includeClinical` y `clinicalSections` | §10, §16 | S01–S03, P04 |
| Historial e historias clínicas | §9.7, §12 | P06, F09 |
| Recuperación e idempotencia ampliada | §8, §11, §14 | S05–S09, R01–R04 |
| Privacidad clínica | §7, §12, §13 | P01–P07, R02 |

Esta especificación termina cuando el comportamiento anterior está demostrado en el escritorio. La existencia de las rutas en API, una captura descargada o una pantalla aislada no constituye por sí sola esa evidencia.
