# Cambios de Nightingale API para el escritorio

**Corte:** 2026-11-18
**Origen:** `nightingale-api@117dc6803fed57c760bdf04822fe48849e37cf21`
**Comparación del catálogo:** paquete de Etapa 2 en `8f30a5a` frente al contrato incluido en esta carpeta.

## 1. Resultado principal

El catálogo pasa de **78 a 113 rutas**, de **127 a 176 esquemas** y de **66 a 104 acciones por lote**. Se añaden 35 rutas GET y 38 acciones; no se retiran rutas ni acciones de la base comparada.

Se conservan `contractVersion=1` y `modelRevision=api-v1.3`. Por tanto, el número de revisión no basta para detectar este cambio: fijar también `sourceHead`, la huella del manifiesto o el contenido de `capabilities.json`.

La implementación de Etapa 3 comprende medicación declarada, planes de cuidados, informes y resultados con adjuntos, plantillas y registros de especialidad, odontología, series clínicas y crecimiento con referencias OMS. El checkpoint C12 está pendiente de aceptación. Esto no prueba todavía un consumidor Rust/SQLite.

## 2. Nuevas funciones y contratos

Todas las rutas de paciente de esta tabla cuelgan de `/v1/accounts/{account_id}/patients/{patient_id}`. `A` representa `/v1/accounts/{account_id}`.

| Bloque | Nuevas lecturas | Nuevas acciones por lote | Reglas principales para el escritorio |
|---|---|---|---|
| Medicación declarada | 3: lista, detalle e historia bajo `/declared-medications` | 4: `DeclarePatientMedication`, `UpdatePatientDeclaredMedication`, `ReviewPatientDeclaredMedication`, `InvalidatePatientDeclaredMedication` | Conserva fuente y fechas parciales. Revisar no cambia la fuente. No crea prescripción, consumo ni adherencia. |
| Planes de cuidados | 12: plan, historia y subcolecciones de objetivos, acciones y revisiones bajo `/care-plans` | 13: crear/actualizar/anular plan; añadir/actualizar/evaluar/anular objetivo; añadir/actualizar/completar/anular acción; añadir/anular revisión | Un plan puede ser preventivo. Completar una acción no evalúa un objetivo. Cerrado y cancelado son terminales. |
| Informes y resultados | 6: informes, detalle, historia, resultados, metadatos de adjunto y `/report-attachments/{attachment_id}/content` | 8: crear/actualizar/corregir informe; añadir/actualizar/anular resultado; cargar/anular adjunto | Corregir un informe sustituye sus resultados vigentes en una aceptación y conserva la historia. Los bytes se descargan con autorización vigente y no viajan en sync. |
| Plantillas y registros | 6: `A/specialty-templates` con detalle/historia y `/specialty-records` con detalle/historia | 6: crear/actualizar/retirar plantilla; capturar/actualizar/anular registro | Cada registro conserva `templateVersion`. Una nueva versión no reescribe registros anteriores ni rellena campos ausentes. |
| Odontología | 6: hallazgos, detalle, historia, actuaciones del hallazgo y detalle/historia de actuación | 7: registrar/actualizar/resolver/anular hallazgo; añadir/actualizar/anular actuación | Usa piezas FDI, superficies y tipos cerrados. Una actuación `performed` exige fecha. No implica otras especialidades. |
| Analítica individual | 2: `/analytics/series` y `/analytics/growth` | Ninguna | Son consultas online. Las series usan tomas válidas y correcciones sin puntos duplicados. Crecimiento explica límites y no emite diagnóstico. |

Los nombres exactos de rutas, modelos, filtros y payloads se deben generar o validar desde [contracts/api-v1/openapi.json](contracts/api-v1/openapi.json) y [contracts/api-v1/accepted-operations.schema.json](contracts/api-v1/accepted-operations.schema.json). La tabla resume el cambio y no sustituye esos archivos.

## 3. Permisos y autorización

`ClinicalPermissions` pasa de ocho a doce campos. Se añaden:

- `declaredMedications`
- `carePlans`
- `diagnosticReports`
- `specialtyTemplates`

Cada sección conserva `none`, `read` o `read_write`. El propietario configura asistentes online mediante `SetMemberClinicalPermissions`; los cambios incrementan la época de permisos e invalidan capturas y cursores del alcance anterior.

**Aclaración vigente:** `clinicalAnalytics` no está en el esquema generado. Las rutas `/analytics/series` y `/analytics/growth` usan actualmente el permiso `measurements`. No implementar una decimotercera sección basándose solo en texto narrativo anterior a la generación final.

La normalización RBAC/ABAC ya está implementada y su plan está cerrado. Unifica el catálogo usado para publicar acciones y para autorizar ejecución, lecturas, resultados, capturas, delta y SSE. Conserva los roles `owner`/`assistant`, las reglas por cuenta/objeto y la autoridad de API.

También cierra el caso AU-32: un recibo clínico histórico sin sección se deniega antes de leer su resultado. El escritorio no debe reutilizar un `operationId` para eludir una revocación ni suponer que `allowedActions` concede acceso a un objeto concreto.

## 4. Sincronización y adjuntos

Con `includeClinical=true`, captura y delta incorporan el estado vigente de los nuevos bloques autorizados:

- Medicación declarada.
- Planes con objetivos, acciones y revisiones.
- Informes y resultados vigentes.
- Plantillas y registros de especialidad.
- Hallazgos y actuaciones odontológicas.

Se conservan las reglas existentes: proyecciones por sección, grupos invisibles que permiten avanzar sin contenido, nueva captura tras cambiar permisos y aplicación atómica de datos y cursor en SQLite por parte del consumidor.

No se descargan historias completas de versiones dentro de la captura. Las historias se consultan por sus rutas online. Los adjuntos aportan metadatos permitidos, pero sus bytes no forman parte del snapshot o delta; se recuperan por la ruta de contenido con reautorización. La analítica también se consulta online.

El consumidor debe conservar `includeClinical=false` hasta disponer de los modelos y proyectores necesarios. No inventar entidades de sync a partir de tablas SQL: usar las proyecciones incluidas en los esquemas generados.

## 5. Otros cambios relevantes

- **Autorización:** el plan de políticas está `Completed`, con C06 aceptado. Su especificación y correspondencia se incluyen en `docs/`.
- **Suscripciones:** especificación funcional aprobada; implementación aún no iniciada. No añadir pantallas o llamadas como si ya existiera el contrato.
- **Facturación de pacientes:** especificación aprobada; no forma parte del contrato actual.
- **Récipes y órdenes de diagnóstico:** especificación aprobada; emisión, PDF, QR y acceso del paciente no están en este catálogo.
- **Hub:** las rutas públicas de micrositios y las acciones limitadas del paciente siguen pendientes de diseño e implementación.

## 6. Límites que debe conservar la documentación del escritorio

- C12 de Etapa 3 está pendiente de aceptación del usuario.
- No se ha acreditado integración real con Rust/SQLite ni con Patient Hub.
- El dataset OMS completo no está incorporado. El cálculo usa fixtures oficiales verificados y devuelve `limitExplanation` cuando falta cobertura; no extrapola ni diagnostica.
- El almacén analítico usa el esquema `analytics` del mismo PostgreSQL en esta entrega; una conexión separada queda diferida.
- Existe adaptador S3 con `aioaws`, pero no se ha probado contra un servicio S3 real. Desarrollo local usa almacenamiento privado en `.tmp/attachments`.
- No hay evidencia de producción, datos reales, saturación, despliegue o cumplimiento FHIR general.

## 7. Lista de trabajo sugerida para `nightingale`

1. Fijar este corte mediante `sourceHead` y las huellas del manifiesto.
2. Regenerar o actualizar los modelos HTTP y de operaciones desde los JSON incluidos.
3. Añadir las cuatro nuevas secciones a la representación local de permisos, sin añadir `clinicalAnalytics`.
4. Incorporar las 38 acciones a Outbox, validación, versiones, resultados y recuperación idempotente.
5. Añadir proyectores de captura/delta para los nuevos estados vigentes y mantener historias, adjuntos y analítica fuera de ese flujo.
6. Implementar la descarga autorizada de adjuntos sin esperar URL pública ni `storageKey`.
7. Reflejar en la interfaz que medicación declarada, prescripción, actividad completada, objetivo evaluado e informe corregido son conceptos distintos.
8. Probar en el repositorio del escritorio captura inicial, delta, cambio de época, revocación, respuesta perdida y correcciones con SQLite real.
9. Mantener fuera del alcance actual suscripciones, facturación, récipes/órdenes y rutas del Hub hasta que existan contratos publicados.

## Fuentes principales

- [Contrato y reglas](docs/api-v1.md)
- [Guía base de Rust](docs/rust-api-guide.md)
- [Permisos y acceso](docs/access-design.md)
- [Especificación RBAC/ABAC](docs/authorization-rbac-abac.md)
- [Especificación clínica](docs/patient-clinical-record.md)
- [OpenAPI](contracts/api-v1/openapi.json)
- [Operaciones aceptadas](contracts/api-v1/accepted-operations.schema.json)
- [Capacidades](contracts/api-v1/capabilities.json)
- [Manifiesto](contracts/api-v1/manifest.json)
