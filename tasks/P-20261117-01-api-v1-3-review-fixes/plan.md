# P-20261117-01-api-v1-3-review-fixes: Correcciones de T01–T11

**Status:** Approved  
**Created:** 2026-11-17  
**Task list:** [todo.md](todo.md)  
**Plan relacionado:** [P-20261116-01-api-v1-3](../P-20261116-01-api-v1-3/plan.md)

## Contexto

La revisión de T01–T11 de `P-20261116-01-api-v1-3` encontró un problema crítico de aislamiento entre revisiones clínicas, tres incompatibilidades altas con el contrato y defectos medios en derivación, validación y anulaciones. Las suites generales pasan porque no ejercitan varios payloads y transiciones reales.

El resultado debe ser una base corregida y verificable antes de iniciar `P-20261116-01-api-v1-3/T12`. No se ampliará el alcance funcional: se corregirán capturas administrativas, perfil, condiciones, alergias y revisiones ya implementadas.

Este documento solo planifica la corrección. Su aprobación no acredita implementación ni activación clínica.

## Enfoque

Ejecutar siete tareas secuenciales y un único checkpoint, sin modificar los identificadores ni la evidencia histórica del plan original.

Separar tres conceptos que hoy están acoplados:

1. El permiso de la sección clínica.
2. La entidad/vista desde la que se resuelve la base de edición.
3. La clave de la revisión, siempre `{patientId, section}`.

No se añadirán dependencias, migraciones, rutas HTTP, comandos IPC ni UI. `includeClinical=false` permanecerá activo. Nightingale API conservará la aceptación y validación remotas.

Antes de cada cambio se trazará el flujo real y se aplicará `$minimal-code`; para APIs de bibliotecas o frameworks se utilizará `$docs-first-framework-code` cuando corresponda. Un único integrador modificará los contratos internos compartidos y cada tarea exigirá pruebas enfocadas antes de marcarse Done.

## Arquitectura y límites

- **Propietarios:** `sync` para compatibilidad de capturas; `clinical_records` para identidad de revisiones, mutaciones y validación.
- **Casos de uso nativos Rust:** recuperar captura administrativa; leer y guardar perfil, condiciones, alergias y revisiones; encadenar ediciones offline; impedir cambios terminales inválidos.
- **Datos SQLite:** reutilizar esquema `0011`/`0012`, vistas aceptadas, `clinical_local` y Outbox. Las revisiones locales ya contienen `draft.section`, por lo que no hace falta `0013` ni reescritura de datos.
- **Interfaz pública:** únicamente las APIs Rust internas existentes y sus ajustes mínimos. No hay cambios Tauri, TypeScript, React ni contratos remotos.
- **Offline:** todas las mutaciones y consultas clínicas corregidas funcionan sin HTTP con la última autorización válida y sobreviven reapertura. Las pruebas de captura usan loopback; no se requiere un servicio para el trabajo clínico local.
- **Sincronización:** `SetPatientClinicalSectionReview` conserva `entityKey=<patient UUID>`; la clave compuesta se limita a proyección y almacenamiento. Solo se corrigen los payloads de las ocho acciones ya implementadas. No se activa descarga clínica.
- **Permisos y versiones:** las lecturas devuelven únicamente la sección solicitada y autorizada. Las bases aceptada/local y `dependsOn` siguen el patrón vigente. Los datos existentes no se reescriben ni reciben nuevos IDs.
- **Nube:** Nightingale API sigue siendo la autoridad. No se crea código en API/Hub ni se ejecutan servidores reales. Las pruebas reales siguen reservadas a T31 del plan original.
- **Recuperación:** una captura con metadatos del formato anterior descarta solo staging y reinicia; Outbox, recibos, conflictos e intenciones permanecen intactos.

## Orden de dependencias

```text
T01 → T02 → T03 → T04 → T05 → T06 → T07 → C01
C01 → P-20261116-01-api-v1-3/T12
```

No habrá tareas paralelas. C01 requiere revisión del usuario antes de continuar con T12 del plan original.

## Cambios clave y tareas

### T01 — Compatibilidad de capturas administrativas

Corregir las observaciones 4 y 9 en `src-tauri/src/components/sync/snapshot.rs` y sus pruebas.

- Interpretar una `SnapshotResponse` sin `clinicalSections` como alcance clínico vacío; conservar el rechazo de secciones no vacías mientras `includeClinical=false`.
- Distinguir un `SyncWindow` anterior válido de metadatos corruptos. En el primer caso, `Resume` devolverá `RecoveryRequired` para que el coordinador ejecute `Restart` y descarte staging; no se reutilizará esa generación.
- Añadir regresiones de deserialización sin el campo, ciclo Resume/Restart con formato anterior y conservación de Outbox/intenciones.

### T02 — Identidad y base correctas de las revisiones

Corregir las observaciones 1 y 2 en `clinical_records/application.rs`, `stage_one.rs` y `adapters/outbound.rs`.

- Introducir el mínimo contrato interno que separe el permiso `Section` del destino de almacenamiento de la mutación. `set_review` resolverá la base sobre `clinical_section_review_view`, no sobre condiciones/alergias.
- Hacer que las lecturas aceptadas y las intenciones de revisión filtren por paciente **y sección**. Reutilizar `draft.section` para las intenciones existentes; no cambiar el `entityKey` remoto.
- Validar que el estado recuperado corresponde a la sección autorizada antes de devolverlo o editarlo.
- Probar primera escritura, segunda edición encadenada, base aceptada, reapertura, ambas secciones del mismo paciente y niveles `none/read/read_write`. Una sección revocada no podrá aparecer mediante la otra.

### T03 — Payloads válidos para fuente clínica

Corregir la observación 3 en `clinical_records/stage_one.rs`.

- Separar la fuente usada en el draft de cualquier entrada opcional y aplicar el default contractual `unknown` cuando falte `source`, sin inferirla de otros datos.
- Impedir que nuevas operaciones serialicen `sourceType:null` en `SetPatientSexAtBirth` y `SetPatientClinicalSectionReview`; mantener coherencia entre draft provisional y payload.
- Cubrir borrado de sexo, fuente explícita y omitida, revisión sin fuente y conservación del significado de `null` en respuestas donde sí está permitido.
- No modificar operaciones antiguas: las que ya contengan un payload inválido permanecerán con su identidad original para revisión.

### T04 — Derivación de revisiones aislada por entidad

Corregir la observación 5 en `clinical_records/adapters/outbound.rs`, `application.rs` y `stage_one.rs`.

- Pasar el `entity_type` esperado a `list_ids` y filtrar también las intenciones locales, además del alcance y paciente.
- Mantener `has_entries` cuando exista una entrada pertinente y `unknown` al retirar la última, sin que perfiles, alergias u otras entidades alteren la revisión de condiciones.
- Probar intenciones de varias secciones para un mismo paciente, lista vacía, primera entrada y retirada de la última.

### T05 — Invariantes de patches y texto

Corregir las observaciones 6 y 8 en `clinical_records/domain.rs` y `stage_one.rs`.

- Hacer que la deserialización de `ClinicalDate` use la misma validación que `parse`; ningún patch podrá introducir fechas inválidas.
- Reutilizar una validación pequeña para todo texto presente: no podrá quedar vacío tras `trim`, pero el contenido no se modificará automáticamente.
- Aplicarla a nombre, sustancia, reacción y motivos de corrección en creación, actualización e invalidación según el esquema.
- Probar fechas como `2026-02-30`, formatos parciales válidos, cadenas vacías/con espacios y rollback sin nueva intención.

### T06 — Anulación terminal

Corregir la observación 7 en `clinical_records/stage_one.rs`.

- Bloquear actualizaciones y nuevas anulaciones cuando la condición o alergia visible ya esté en `entered-in-error`.
- Devolver `INVALID_STATE_TRANSITION` antes de escribir Outbox; no permitir reapertura mediante un patch de verificación.
- Probar update e invalidate sobre estado aceptado y provisional terminal, con Outbox y draft anteriores intactos. `refuted` seguirá siendo editable y distinto de `entered-in-error`.

### T07 — Contrato de las mutaciones reales y cierre

Cerrar la brecha de cobertura señalada por la revisión.

- Reutilizar el comprobador JSON Schema de las pruebas de sincronización, sin duplicarlo, para validar los envelopes realmente persistidos en Outbox.
- Cubrir las ocho acciones implementadas: sexo al nacer; crear/editar/anular condición; revisión; crear/editar/anular alergia. Comprobar acción, `entityKey`, versión, dependencias y payload, no solo fixtures escritas a mano.
- Incluir los casos límite de T01–T06, reapertura y conservación de intenciones antiguas sin reescritura.
- Actualizar los checklists de este plan y mantener T12 del plan original bloqueada hasta revisión del usuario en C01.

## Verificación

Cada tarea ejecutará sus pruebas enfocadas y no se marcará Done con regresiones rojas. En C01 se ejecutará:

```sh
cargo test --workspace --locked components::clinical_records
cargo test --workspace --locked tests::components::sync
pnpm quality
node --test tests/ui/*.test.mjs
pnpm build:desktop
git diff --check
git status --short
```

La revisión manual comprobará, con datos ficticios:

1. Captura administrativa sin `clinicalSections` y recuperación del formato anterior sin pérdida de Outbox.
2. Revisiones independientes de condiciones/alergias, segunda edición y reapertura.
3. Ausencia de lectura cruzada con una sección en `none`.
4. Payloads reales válidos, fechas/textos inválidos rechazados y anulaciones terminales sin nuevas operaciones.
5. `includeClinical=false` y ausencia de cambios en IPC/UI o en los artefactos generados del contrato.

No se presentarán pruebas loopback como integración API real. C01 requiere revisión del usuario antes de continuar con T12.

## Riesgos y mitigaciones

- **Mezclar revisiones existentes:** filtrar por sección tanto vistas como drafts; probar ambas secciones con el mismo paciente y permisos distintos.
- **Romper idempotencia:** no reescribir operaciones antiguas ni cambiar sus IDs, payloads o dependencias.
- **Perder trabajo al recuperar capturas:** descartar únicamente staging y comprobar Outbox antes/después.
- **Ocultar defectos tras fixtures:** validar los envelopes efectivamente generados y persistidos por los casos de uso.
- **Activar una vertical incompleta:** conservar `includeClinical=false` y no modificar proyectores, IPC o UI.

## Supuestos

- Se crea un plan nuevo en lugar de alterar los IDs o la evidencia del plan activo, conforme a `tasks/README.md`.
- No se necesita migración: las revisiones aceptadas ya tienen `section` y las intenciones existentes la conservan en `draft.section`.
- El default `unknown` se aplicará a nuevas operaciones sin fuente; no se inventará una fuente clínica ni se modificará el contenido de operaciones previas.
- Las operaciones antiguas inválidas no se borran ni se reparan automáticamente porque cambiar payload, acción o ID rompería idempotencia y revisión.
- No se corregirán hallazgos fuera del alcance de T01–T11 ni se implementarán T12–T32 durante este plan.
