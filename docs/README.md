# Documentación del escritorio: origen y revisión

> **Patient Hub, 2026-11-14:** la fuente editable del Hub se reúne en [patient-hub-docs/](../patient-hub-docs/README.md), con su [plan maestro](../patient-hub-docs/Master-Plan.md) y [especificación técnica](../patient-hub-docs/especificacion-tecnica.md). Sus acuerdos sustituyen el servidor propio del Hub y añaden las dos plantillas públicas. Las versiones anteriores de esta página se conservan como registro de origen, no como definición actual de ese reparto.

**Importación aportada por el usuario:** disponible al iniciar la revisión del 2026-10-23.
**Revisión documental:** 2026-10-23-r2, alineación y criterios P05/P06 aprobados por el usuario; sin implementación.
**Revisión documental:** 2026-10-29, registro de `docs/contracts/` como estado vigente de Nightingale API y retiro de `docs/database-schema.md` de este repositorio; sin implementación.
**Revisión documental:** 2026-11-16, copia completa de `api-v1.3`, guía de uso y ejemplos; conserva los límites de consumidores y producción.
**Revisión documental:** 2026-11-18, nuevo corte de `api-v1.3` con Etapas clínicas 1–3 publicadas en API y adoptadas como objetivo del escritorio; no acredita su implementación local.
**Revisión documental:** 2026-11-22 (histórica), exportación anterior con 117 rutas, 205 esquemas, correcciones contractuales y cuatro lecturas online de vademecum; C12 de Etapa 3 queda registrado como aceptado en API, sin acreditar consumidores de escritorio.
**Revisión documental:** 2026-12-06 (histórica), exportación anterior con 168 rutas, 323 esquemas, 120 acciones por lote (15 online-only) y 45 proyecciones, incorporando el contrato de documentos clínicos (`P-20261117-04-clinical-documents`).
**Revisión documental:** 2026-12-12 (histórica), exportación anterior de Fase 1 de especialidades (`nightingale-api/P-20261211-01-specialty-core-foundation`) con 168 rutas, 324 esquemas, 122 acciones por lote (16 online-only) y 45 proyecciones.
**Revisión documental:** 2026-12-28 (histórica), exportación anterior de `P-20261227-01-general-medicine-core-api` (`C01`–`C03`, `alembic head: 20261227_03`) con 225 rutas, 482 esquemas HTTP, 191 acciones por lote (20 online-only); `API HEAD = df39a8cce0b311fe81531528792371ec3d23afaa`, `sourceHead = 8914587f7bdb5dbf902d8c971c5d6b85f6b2a895` y `sourceSha256 = 2fc03186f3909452114e564272b9b21ab2a663ddcac1584b0652cfbf1c34b183`. Desktop Ola 1 (`P-20261227-01-general-medicine-core-desktop` `T01`–`T09`) implementa únicamente el alcance de `C01`.
**Revisión documental:** 2026-12-30, exportación oficial de `P-20261227-02-ux-automation-ai-api` Fases 1–3 (`C01`–`C03`, `alembic head: 20261230_02`) con 243 rutas, 509 esquemas HTTP, 193 acciones por lote (23 online-only); `sourceHead = bf668fe8e9c855f1123b000a6be5ede24dd0a027` (con cambios de Fases 1–3 sin commitear reflejados en `sourceSha256`) y `sourceSha256 = 64fdf6c6679d82dc03d642c41204fe81b4154a98ce5040c3979b037c2057872d`.
**Origen:** carpeta `docs/` del proyecto [Nightingale](https://github.com/odiseo0/nightingale). El usuario aportó estos archivos; no se ha contrastado la copia con una revisión remota. La importación no incluye un identificador Git del origen.

El usuario trasladará esta documentación al repositorio original del escritorio. Se conservan los nombres, carpetas y destinos de enlaces originales. Las rutas hacia planes del escritorio se evalúan en su repositorio; esta copia no los incluye. No se modifica aquí ese repositorio ni se crea una ubicación relativa para los archivos de API.

## Versiones de origen

| Documento | Versión o fecha declarada en el origen | Ajuste del 2026-10-23 |
|---|---|---|
| [Plan maestro](master-plan.md) | 0.3, 2026-10-21 | D06, límite de reintentos, propiedad de fuentes y criterios P05/P06 |
| [Arquitectura técnica](technical-architecture.md) | 0.3, 2026-10-21 | D06, invalidación atómica de confirmación, resultado desconocido y criterios P05/P06 |
| [SRS](srs.md) | 0.5, 2026-10-21 | Permisos vigentes al aceptar, solicitud separada y ofertas con asignación por personal |
| [ADR de tres proyectos](decisions/transactional-sync-three-projects.md) | Aceptado el 2026-10-21 | D06 y criterios P05/P06 aprobados y revisables |
| [ADR de acceso SQL directo](decisions/native-desktop-cloud-boundaries.md) | Sustituido el 2026-10-21 | Ninguno; solo historial, no instrucciones vigentes |
| [ADR de la base](decisions/desktop-foundation.md) | 2026-10-19, con notas del 2026-10-21 | Sin cambios; enlace original al plan conservado |
| [Guía de desarrollo](operations/development.md) | Sin número de versión; incluye notas del 2026-10-21 | D06; enlace original a C05 conservado |
| [Referencia a Nightingale API](specifications/nightingale-api.md) | Antes: especificación inicial 0.1, 2026-10-21 | Referencia por repositorio y documento a la fuente API, sin cuerpo duplicado ni ruta entre repositorios |
| [Referencia al Hub](specifications/nightingale-patient-hub.md) | Recopilación 0.2, 2026-11-14 | Especificación reunida en [patient-hub-docs/](../patient-hub-docs/README.md); ruta anterior conservada como referencia |
| [Contrato API v1](contracts/api-v1/nightingale-api.md) | Copia de consulta exportada de `nightingale-api`, revisión `api-v1.3`, corte 2026-11-22 | Bundle oficial completo; los JSON fijan el catálogo actual cuando la guía narrativa conserva alcance anterior |

## Diseño e interfaz

- [Plan Maestro de Diseño e Interfaz](design-master-plan.md), versión 0.1, estado **Aprobado**: fuente de verdad UI/UX para superficies, recorridos, componentes, estados, accesibilidad, frontend y planes derivados. Su aprobación no autoriza por sí misma la ejecución de diseño o implementación.

## Contrato API v1 (`docs/contracts/`)

La carpeta [contracts/](contracts/) conserva la copia de consulta del contrato vigente de Nightingale API, exportada desde `nightingale-api` con `scripts/export_contracts.py`. El corte vigente 2026-12-30 procede de `nightingale-api/contracts/api-v1/` tras completar las Fases 1–3 (`C01`–`C03`) de `P-20261227-02-ux-automation-ai-api` (`alembic head: 20261230_02`). Su manifiesto fija `sourceHead=bf668fe8e9c855f1123b000a6be5ede24dd0a027` (con cambios sin commitear de Fases 1–3 reflejados en el hash) y `sourceSha256=64fdf6c6679d82dc03d642c41204fe81b4154a98ce5040c3979b037c2057872d`, contrato v1, revisión `api-v1.3`, 243 rutas, 509 esquemas HTTP, 193 acciones por lote (23 online-only). Incorpora permisos unificados de miembro, invitaciones por código/token, frescura BCV (`fetchedAt`/`source`), acciones online atómicas (`CreateAndIssuePatientCharge`, `CreateAndEmitClinicalDocument`), subida binaria multipart `POST /v1/accounts/{account_id}/patients/{patient_id}/report-attachments` (15 MiB archivo / 16 MiB cuerpo HTTP), retiro de `UploadReportAttachment` de `sync/operations` y el componente HTTP online `ai_credits` (`D67`: proxy stateless OpenRouter ZDR + ledger USD/VES BCV). Su publicación en API no acredita por sí sola los consumidores de escritorio correspondientes. Los cortes anteriores (`2026-12-30` Fases 1–2, `2026-12-28`, `2026-12-21`, `2026-12-12`, `2026-12-06` y `2026-11-22`) permanecen como referencia histórica.

- `contracts/api-v1/openapi.json`, `public-models.schema.json`, `accepted-operations.schema.json`, `sse.schema.json`, `capabilities.json` y `manifest.json` son **artefactos generados y copia fija**: no se editan a mano en este repositorio. Una actualización del contrato se recibe copiando completa la nueva exportación desde `nightingale-api`; `manifest.json` conserva las huellas de verificación.
- `contracts/README.md` es el índice de procedencia y el [procedimiento repetible de actualización](contracts/README.md) propio del escritorio. Los siete archivos del bundle y los ejemplos se importan; el índice local explica exportación intencional, copia completa, diff semántico, impacto documental y verificaciones.
- `contracts/api-v1/nightingale-api.md` es la especificación y guía portable de consulta. Conserva narrativa histórica de Etapas 1–2 y otras formas anteriores: para catálogo, campos y reglas publicadas prevalecen los JSON. No se corrige manualmente la copia importada.
- `contracts/examples.json` conserva ejemplos ficticios comprobados en API; se copia desde la misma entrega y no contiene credenciales reales.
- *(Nota histórica de corte `2026-11-22`: aquel corte añadió cuatro GET autenticados y online de vademecum, sin permiso clínico, Outbox, captura, delta o almacenamiento offline; también exigió resultados completos en `CorrectDiagnosticReport` y actualizó `CarePlanGoalResponse`/historia, `ReportAttachmentResponse` y `SeriesResponse`.)*
- El esquema físico PostgreSQL **no vive en este repositorio**: la fuente editable es `nightingale-api/docs/database-schema.md`, conforme al propio contrato (§5.6). El escritorio no interactúa con la base de datos directamente y consume el API solo por sus contratos HTTP.

## Documentación técnica de implementación

La [especificación del escritorio para API v1.3](specifications/desktop-api-v1.3.md) define el delta contractual, la actualización del consumidor, la vertical clínica objetivo de Etapas 1–3 y las consultas online de vademecum. Su estado es borrador para revisión; no acredita implementación ni reemplaza los artefactos fijos del contrato. *(Nota histórica de esa especificación: al redactarse cubría Etapas 1–2 con ocho permisos y nueve proyectores clínicos; el código actual en `src-tauri/` ya implementa 12 permisos clínicos, 2 de documentos clínicos, 3 de inventario, 3 de facturación y 60 proyecciones.)* C12 de Etapa 3 fue aceptado en API el 2026-11-18. El vademecum está aceptado localmente en API y ya tiene consumidor de escritorio online y de solo lectura (ver la [guía del componente](technical/components/vademecum.md)); su verificación real contra API/OIDC con release activo sigue pendiente y no tiene revisión profesional acreditada.

Las guías de módulos viven en [technical/components/](technical/components/):
[cuenta](technical/components/account.md),
[servicios](technical/components/services.md),
[identidad](technical/components/identity.md),
[dispositivos](technical/components/devices.md),
[sincronización](technical/components/sync.md),
[agenda y disponibilidad](technical/components/scheduling.md),
[citas y historia](technical/components/appointments.md),
[pacientes](technical/components/patients.md),
[registro clínico](technical/components/clinical-records.md),
[vademecum online](technical/components/vademecum.md),
[plataforma](technical/components/platform.md) y
[núcleo compartido](technical/components/shared-kernel.md).
El [catálogo de datos de referencia](technical/reference-data.md) documenta las
listas de países y zonas, su origen y el acceso común desde Rust.

## Propiedad y uso

- Nightingale API mantiene su especificación general en `docs/nightingale-api.md` y la clínica en `docs/patient-clinical-record.md`. La referencia local [specifications/nightingale-api.md](specifications/nightingale-api.md) dirige a la guía portable vigente sin duplicarla. Su registro `docs/decisions.md` distingue criterios confirmados y detalles pendientes; esas rutas pertenecen al repositorio de API.
- La SRS, el plan, la arquitectura y los ADR del producto pertenecen al escritorio. El usuario trasladará los archivos revisados; esta revisión no acredita ese traslado ni la implementación del producto.
- El Hub posee su interfaz web; Nightingale API posee sus contratos HTTP, accesos, políticas, solicitudes y datos de servidor. La especificación del producto se reúne en `patient-hub-docs/` hasta un traslado explícito al repositorio del Hub. **Esa carpeta no está presente en este checkout**; sus enlaces conservan el destino acordado, pero este plan de alineación API no reconstruye ni traslada esa documentación.
- El contrato vigente de Nightingale API se consulta en este repositorio solo a través de la copia fija de [contracts/](contracts/); cualquier cambio que interactúe con el API deberá leerla primero y no editar sus artefactos.
- P05/P06 están aprobados como criterios: solicitud separada del estado de cita e interés por oferta separado de reserva autorizada por personal. El usuario podrá cambiarlos antes o durante la implementación. Los ciclos, canales, prioridades y plazos que faltan siguen pendientes.

Antes de cambiar un contrato, corregir su fuente propietaria y renovar la referencia de consumo. No volver a añadir una especificación API independiente en `specifications/nightingale-api.md`.
