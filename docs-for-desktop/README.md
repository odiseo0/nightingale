# Nightingale API · documentación para el escritorio

**Corte:** 2026-11-18
**Repositorio de origen:** `nightingale-api`
**Commit de origen:** `117dc6803fed57c760bdf04822fe48849e37cf21` (`117dc68`)
**Contrato remoto:** `contractVersion=1`
**Revisión publicada de modelos:** `modelRevision=api-v1.3`

Esta carpeta reúne la documentación que necesita el repositorio `nightingale` para actualizar su documentación y su consumo de Nightingale API. Las carpetas `docs/` y `contracts/` contienen copias sin cambios de las fuentes de API en el commit indicado. Este índice y [RESUMEN-DE-CAMBIOS.md](RESUMEN-DE-CAMBIOS.md) se han preparado para este traslado.

## Empezar aquí

1. Lee [RESUMEN-DE-CAMBIOS.md](RESUMEN-DE-CAMBIOS.md) para conocer el alcance nuevo y sus límites.
2. Fija el consumidor a [contracts/api-v1/manifest.json](contracts/api-v1/manifest.json) y conserva juntos todos los artefactos de `contracts/`.
3. Usa [contracts/api-v1/openapi.json](contracts/api-v1/openapi.json) para HTTP y [contracts/api-v1/accepted-operations.schema.json](contracts/api-v1/accepted-operations.schema.json) para las escrituras por lote.
4. Consulta [docs/api-v1.md](docs/api-v1.md) para las reglas de transporte, operaciones, sincronización y Etapa 3.
5. Usa [docs/rust-api-guide.md](docs/rust-api-guide.md) para el recorrido base de Rust, teniendo en cuenta las aclaraciones de este índice.

## Estado comprobado del paquete

Los valores siguientes proceden de los JSON incluidos, no de los recuentos históricos de las guías:

| Dato | Valor en este corte |
|---|---|
| Rutas OpenAPI | 113 |
| Esquemas HTTP | 176 |
| Acciones aceptadas por lote | 104 |
| Acciones nuevas respecto del paquete de Etapa 2 | 38; ninguna retirada |
| Rutas nuevas respecto del paquete de Etapa 2 | 35; ninguna retirada |
| Secciones en `ClinicalPermissions` | 12 |
| `contractVersion` | 1, sin cambio |
| `modelRevision` | `api-v1.3`, sin cambio |

Etapa 3 está implementada y comprobada en el servidor, pero su checkpoint final C12 sigue pendiente de aceptación del usuario. La integración con Rust/SQLite, Patient Hub, datos reales, despliegue y producción no está acreditada por este paquete.

## Cómo leer las copias

Los JSON generados fijan las formas públicas actuales. Algunas guías narrativas conservan encabezados y secciones históricas de cuando solo existían las Etapas 1 y 2:

- `contracts/api-v1/nightingale-api.md` y `docs/rust-api-guide.md` describen la base de consumo, pero sus recuentos de 78 rutas, 127 esquemas y 66 acciones, y su catálogo clínico de ocho secciones, no incluyen Etapa 3.
- `docs/api-v1.md` conserva su encabezado de Etapa 2. Su §12 contiene el diseño incorporado de Etapa 3; para saber qué está publicado realmente, contrastar siempre con `manifest.json`, `capabilities.json` y OpenAPI.
- La revisión sigue siendo `api-v1.3`: no usar la mención futura a `api-v1.4` de `docs/api-v1.md` como si ya estuviera publicada.
- `ClinicalPermissions` tiene doce campos. `clinicalAnalytics` no forma parte del contrato generado; las consultas actuales de analítica usan el permiso `measurements`.
- Las referencias a `tasks/`, `src/`, `test-support/`, `nightingale-desktop-docs/` y antiguos documentos del escritorio dentro de las copias señalan contexto externo que no se incluye aquí. Resolverlas en el commit de origen o en el repositorio del escritorio, según corresponda.

No editar los JSON generados ni mezclar archivos de cortes distintos. `manifest.json` conserva su propio `sourceHead=8b72ccce2dc0c9fa6164f893e0d7a62434e16e80`, correspondiente a la generación de los contratos; el commit de este paquete incluye además los cierres documentales posteriores. `database-schema.md` es una referencia física interna de API, no un contrato SQL para el escritorio.

## Contenido

| Ruta | Uso para el escritorio |
|---|---|
| [RESUMEN-DE-CAMBIOS.md](RESUMEN-DE-CAMBIOS.md) | Cambios de Etapa 3, autorización, impacto y pendientes |
| [contracts/README.md](contracts/README.md) | Contenido y procedencia de los artefactos |
| [contracts/api-v1/](contracts/api-v1/) | OpenAPI, JSON Schema, capacidades, manifiesto y guía portable |
| [contracts/examples.json](contracts/examples.json) | Ejemplos ficticios de operaciones |
| [docs/api-v1.md](docs/api-v1.md) | Reglas completas del contrato HTTP y de sincronización |
| [docs/rust-api-guide.md](docs/rust-api-guide.md) | Flujo base de autenticación, Outbox, captura, delta, SSE y errores |
| [docs/access-design.md](docs/access-design.md) | Identidad, dispositivos, permisos y correspondencia de autorización |
| [docs/authorization-rbac-abac.md](docs/authorization-rbac-abac.md) | Modelo funcional RBAC/ABAC y obligaciones del consumidor |
| [docs/patient-clinical-record.md](docs/patient-clinical-record.md) | Alcance funcional clínico y casos de aceptación |
| [docs/contracts.md](docs/contracts.md) | Propiedad y compatibilidad de contratos |
| [docs/decisions.md](docs/decisions.md) | Decisiones vigentes y sus límites |
| [docs/nightingale-api.md](docs/nightingale-api.md) | Alcance general de API |
| [docs/architecture.md](docs/architecture.md) | Contexto técnico de API |
| [docs/database-schema.md](docs/database-schema.md) | Referencia física interna; no contrato del escritorio |
| [docs/quality.md](docs/quality.md) | Criterios de calidad, pruebas y límites |
| [docs/operations/development.md](docs/operations/development.md) | Desarrollo y evidencia de API |
| [docs/sources.md](docs/sources.md) | Procedencia documental histórica |

## Especificaciones aprobadas que no son funciones actuales

Los documentos siguientes sirven para planificar, pero no describen rutas o modelos disponibles en este paquete:

- [docs/account-subscriptions.md](docs/account-subscriptions.md): suscripciones y verificación manual.
- [docs/patient-billing.md](docs/patient-billing.md): facturación administrativa de pacientes.
- [docs/clinical-documents.md](docs/clinical-documents.md): récipes, órdenes, PDF y QR.

Tampoco hay endpoints de micrositios o acciones del paciente del Hub. La medicación declarada no equivale a prescripción.

## Actualizar este paquete

En el próximo corte, sustituir juntas las copias de `docs/` y `contracts/` desde un mismo commit de API. Actualizar aquí la fecha y el commit, revisar `manifest.json` y `capabilities.json`, y renovar el resumen de cambios. No copiar solo OpenAPI: las operaciones por lote, capacidades, ejemplos y reglas de sincronización forman parte del mismo contrato.
