# Referencia: Nightingale API

**Estado:** referencia de consulta; no es una especificación editable independiente.
**Actualización documental:** 2026-12-30.
**Decisión:** [Tres proyectos y API transaccional](../decisions/transactional-sync-three-projects.md).

La especificación operativa y la guía de uso base para el escritorio son la [referencia portable Nightingale API `api-v1.3`](../contracts/api-v1/nightingale-api.md). Ese documento explica acceso, contratos, endpoints, operaciones, datos clínicos, sincronización, errores y recuperación. Sus artefactos OpenAPI/JSON Schema, capacidades, manifiesto y ejemplos se conservan en la misma copia fija de `docs/contracts/`. La guía conserva narrativa anterior de Etapas 1–2; para el corte actual (`2026-12-30`, `sourceHead=bf668fe8e9c855f1123b000a6be5ede24dd0a027`, `sourceSha256=64fdf6c6679d82dc03d642c41204fe81b4154a98ce5040c3979b037c2057872d`) prevalecen los JSON: 243 rutas, 509 esquemas HTTP, 193 acciones (23 online-only), doce permisos clínicos, dos permisos de documentos clínicos, tres permisos de inventario, tres permisos de facturación y 60 proyecciones, incluidas lecturas online de vademecum, documentos clínicos (`P-20261117-04-clinical-documents`), especialidades y Medicina General (`P-20261227-01-general-medicine-core-api`), y las Fases 1–3 de `P-20261227-02-ux-automation-ai-api` (permisos unificados, invitaciones por código, frescura BCV, `CreateAndIssuePatientCharge`, `CreateAndEmitClinicalDocument`, `POST .../report-attachments` multipart 15 MiB archivo / 16 MiB cuerpo HTTP, retiro de `UploadReportAttachment` de `sync/operations`, y 14 rutas / 16 operaciones HTTP online de `ai_credits` `D67`). La disponibilidad de estas rutas y acciones en el API no acredita por sí sola sus consumidores en el escritorio.

La fuente propietaria sigue en el repositorio **Nightingale API**: `docs/nightingale-api.md` para el alcance general, `docs/patient-clinical-record.md` para el alcance clínico, `docs/clinical-documents.md` para documentos clínicos, `docs/api-v1.md` para el comportamiento HTTP y los modelos de `src/api/*/domain` para los esquemas generados. Esas rutas identifican documentos del repositorio de API; no son rutas relativas del escritorio.

El contrato `api-v1.3` conserva `contractVersion=1` e incluye las Etapas clínicas 1–3, el vademecum online, los documentos clínicos imprimibles y el corte 2026-12-12 de módulos por cuenta, mediciones pediátricas, perfil perinatal y crecimiento OMS en días. Su disponibilidad en API no acredita los modelos, permisos, proyectores, UI o recorridos correspondientes en Rust/SQLite/React: el consumidor de documentos clínicos queda planificado en `tasks/P-20261206-02-clinical-documents-desktop/` (Draft) y Fase 1 de especialidades en `tasks/P-20261211-01-desktop-specialty-foundation/`. El contrato del Patient Hub sigue en su especificación y no forma parte de la interfaz de escritorio.

La [especificación del escritorio para API v1.3](desktop-api-v1.3.md) define el alcance objetivo del consumidor, la vertical clínica de Etapas 1–3 y las cuatro consultas online de vademecum. No sustituye el contrato remoto ni acredita su implementación.

Esta ruta contenía la especificación inicial 0.1 del 2026-10-21, trasladada al repositorio de API. Se conserva como punto de enlace del escritorio, sin mantener una segunda especificación editable ni duplicar el contrato.

## Referencias

- [Guía y contrato API v1.3](../contracts/api-v1/nightingale-api.md).
- [Master Plan](../master-plan.md), [arquitectura](../technical-architecture.md) y [documentación del Hub](../../patient-hub-docs/README.md).
- [OWASP REST Security](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html), [RFC 8252](https://www.rfc-editor.org/rfc/rfc8252.html) y [RFC 9700](https://www.rfc-editor.org/rfc/rfc9700.html).
