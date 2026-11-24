# Referencia: Nightingale API

**Estado:** referencia de consulta; no es una especificación editable independiente.
**Actualización documental:** 2026-11-22.
**Decisión:** [Tres proyectos y API transaccional](../decisions/transactional-sync-three-projects.md).

La especificación operativa y la guía de uso base para el escritorio son la [referencia portable Nightingale API `api-v1.3`](../contracts/api-v1/nightingale-api.md). Ese documento explica acceso, contratos, endpoints, operaciones, datos clínicos, sincronización, errores y recuperación. Sus artefactos OpenAPI/JSON Schema, capacidades, manifiesto y ejemplos se conservan en la misma copia fija de `docs/contracts/`. La guía conserva narrativa anterior de Etapas 1–2; para el corte actual prevalecen los JSON: 117 rutas, 205 esquemas, 104 acciones, doce permisos y 37 proyecciones, incluidas cuatro lecturas online de vademecum.

La fuente propietaria sigue en el repositorio **Nightingale API**: `docs/nightingale-api.md` para el alcance general, `docs/patient-clinical-record.md` para el alcance clínico, `docs/api-v1.md` para el comportamiento HTTP y los modelos de `src/api/*/domain` para los esquemas generados. Esas rutas identifican documentos del repositorio de API; no son rutas relativas del escritorio.

El contrato `api-v1.3` conserva `contractVersion=1` e incluye las Etapas clínicas 1–3 y el vademecum online en el corte 2026-11-22. Su disponibilidad no acredita los modelos, permisos, proyectores o recorridos correspondientes en Rust/SQLite. El escritorio implementa Etapas 1–2 contra el corte anterior; Etapa 3 y vademecum son objetivos pendientes. El contrato del Patient Hub sigue pendiente y no forma parte de esta copia. C12 de Etapa 3 fue aceptado en API el 2026-11-18; la revisión profesional del contenido del vademecum y los consumidores no quedan acreditados por su exportación.

La [especificación del escritorio para API v1.3](desktop-api-v1.3.md) define el alcance objetivo del consumidor, la vertical clínica de Etapas 1–3 y las cuatro consultas online de vademecum. No sustituye el contrato remoto ni acredita su implementación.

Esta ruta contenía la especificación inicial 0.1 del 2026-10-21, trasladada al repositorio de API. Se conserva como punto de enlace del escritorio, sin mantener una segunda especificación editable ni duplicar el contrato.

## Referencias

- [Guía y contrato API v1.3](../contracts/api-v1/nightingale-api.md).
- [Master Plan](../master-plan.md), [arquitectura](../technical-architecture.md) y [documentación del Hub](../../patient-hub-docs/README.md).
- [OWASP REST Security](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html), [RFC 8252](https://www.rfc-editor.org/rfc/rfc8252.html) y [RFC 9700](https://www.rfc-editor.org/rfc/rfc9700.html).
