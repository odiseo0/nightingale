# Task List: P-20261116-01-api-v1-3

**Plan:** [plan.md](plan.md)  
**Status del plan:** In progress  
**Updated:** 2026-11-16

## Instrucción vigente

El usuario aceptó C01 y autorizó continuar directamente hasta T11. T01–T11 están completas; C02 y C03 tienen evidencia dentro de esa autorización continua. La ejecución se detiene antes de T12. C04, la activación clínica y las fases posteriores permanecen abiertos.

**Reserva de migraciones:** `0011_identity_clinical_access` y `0012_clinical_records`.  
**Responsable de integración:** quien ejecute el plan; un único responsable para migraciones, composición, proyectores, comandos y permisos.  
**Orden:** secuencial; cada checkpoint requiere revisión del usuario antes de la fase siguiente.  
**Reglas comunes:** conservar trabajo ajeno y los artefactos generados del contrato; aplicar `$minimal-code` antes de código y `$docs-first-framework-code` cuando corresponda; usar solo datos ficticios.  
**Activación:** `includeClinical=false` hasta completar T28 y recibir aprobación de C07. T29 es el único punto de activación en producción.

## T01: Alinear alcance y contratos internos

**Status:** Done

**Description:** Alinear las fuentes generales con la vertical clínica aprobada y fijar los contratos internos antes de tocar el consumidor. Reservar las migraciones y la correspondencia con los 34 criterios de aceptación.

**Acceptance criteria:**
- [x] `AGENTS.md`, `README.md`, SRS, Plan Maestro, arquitectura y Plan de Diseño no conservan una prohibición vigente incompatible con la vertical aprobada.
- [x] Propietarios, 24 acciones, nueve proyecciones, vistas locales, migraciones y comandos previstos están identificados.
- [x] Los artefactos generados y los planes históricos permanecen intactos.

**Verification:**
- [x] Focused checks: enlaces y referencias revisados; las fuentes apuntan a `desktop-api-v1.3.md`.
- [x] Build or broader check: `git diff --check` correcto (solo avisos de conversión LF/CRLF).
- [x] Manual check: trazabilidad C01–C05, P01–P07, F01–F09, S01–S09 y R01–R04 revisada en plan §Verificación y especificación §15.

**Dependencies:** Ninguna; requiere instrucción de inicio.

**Files likely touched:**
- `AGENTS.md`, `README.md`
- `docs/srs.md`, `docs/master-plan.md`, `docs/technical-architecture.md`, `docs/design-master-plan.md`
- `docs/specifications/desktop-api-v1.3.md`
- `tasks/P-20261116-01-api-v1-3/{plan,todo}.md`

## T02: Establecer la línea base administrativa `api-v1.3`

**Status:** Done

**Description:** Consolidar la actualización de revisión ya presente y demostrar que la administración existente funciona con `includeClinical=false`.

**Acceptance criteria:**
- [x] Manifiesto, cinco huellas, `contractVersion=1`, `modelRevision=api-v1.3` y 42 acciones anteriores tienen regresiones.
- [x] La solicitud de captura envía explícitamente `includeClinical=false`.
- [x] No se activan modelos ni descargas clínicas.

**Verification:**
- [x] Focused tests: `cargo test --workspace --locked tests::components::sync`: 65 passed, 0 failed; 3 pruebas reales/manuales ignoradas no contadas como éxito.
- [x] Build or broader check: `pnpm quality`: build, formato, Clippy, 378 pruebas de biblioteca, 5 de persistencia y 1 doc-test correctos; 9 pruebas opt-in ignoradas no contadas como éxito.
- [x] Manual check: cuerpo `{"includeClinical":false}` verificado en la petición HTTP; cinco huellas del bundle correctas; `git diff --check` sin errores. `node --test tests/ui/*.test.mjs`: 16 passed.

**Dependencies:** T01.

**Files likely touched:**
- `src-tauri/src/components/sync/adapters/{api,remote_models}.rs`
- `src-tauri/src/components/sync/snapshot.rs`
- `src-tauri/src/tests/components/sync/`
- `src-tauri/test-support/` o fixtures existentes del consumidor

## C01: Revisión de alcance y línea base

- [x] Fuentes alineadas y contratos internos revisados.
- [x] Regresiones administrativas y `pnpm quality` correctos.
- [x] `includeClinical=false` comprobado en solicitud y prueba.
- [x] Revisión y aceptación del usuario antes de T03 («Aprobado, puedes continuar directo hasta T11»).

## T03: Persistir permisos clínicos sin heredar acceso indebido

**Status:** Done

**Description:** Modelar y guardar las ocho secciones de permisos clínicos. Las instalaciones anteriores no recibirán privilegios clínicos por inferencia.

**Acceptance criteria:**
- [x] `ClinicalLevel`, `ClinicalPermissions` y `ClinicalSection` cubren las ocho secciones y sus nombres contractuales.
- [x] `AccessResponse` y `AccountAccess` consumen `clinicalPermissions` requerido por `api-v1.3`.
- [x] `0011_identity_clinical_access` deja registros anteriores sin alcance clínico efectivo hasta refrescar acceso.
- [x] `none`, `read` y `read_write` se comportan según contrato, sin defaults locales de concesión.

**Verification:**
- [x] Focused tests: matriz de ocho secciones, migración desde esquema 10, rollback, guardado y reapertura correctos.
- [x] Build or broader check: `cargo test --workspace --locked components::identity`: 14 passed, 2 opt-in ignoradas; `cargo check --workspace --all-targets --locked` correcto.
- [x] Manual check: esquema anterior conserva `clinical_permissions=NULL`; lectura y escritura se deniegan hasta una respuesta válida.

**Dependencies:** C01.

**Files likely touched:**
- `src-tauri/migrations/0011_identity_clinical_access.sql`
- `src-tauri/src/components/identity/{api,domain,repository}.rs`
- `src-tauri/src/components/account/adapters/online.rs`
- `src-tauri/src/platform/sqlite/mod.rs`
- `src-tauri/src/tests/components/identity/`

## T04: Modelar el alcance clínico de capturas y cursores

**Status:** Done

**Description:** Añadir `SnapshotRequest` y `clinicalSections`, conservar su alcance durante recuperación y detectar cualquier cambio que exija captura nueva.

**Acceptance criteria:**
- [x] La captura conserva `includeClinical`, secciones efectivas, ventana y época.
- [x] Cambios de secciones, ventana o época impiden reutilizar el cursor anterior.
- [x] Reinicios entre páginas no mezclan generaciones ni borran Outbox.
- [x] El modo clínico solo está disponible en fixtures; producción sigue administrativa.

**Verification:**
- [x] Focused tests: `cargo test --workspace --locked tests::components::sync::snapshot_tests`: 8 passed.
- [x] Build or broader check: `cargo test --workspace --locked tests::components::sync`: 67 passed, 3 opt-in ignoradas.
- [x] Manual check: reinicio, captura vencida, metadatos incompatibles y cursor sin alcance administrativo fuerzan recuperación sin borrar Outbox.

**Dependencies:** T03.

**Files likely touched:**
- `src-tauri/src/components/sync/{snapshot,remote}.rs`
- `src-tauri/src/components/sync/adapters/api.rs`
- `src-tauri/src/tests/components/sync/{snapshot_tests,download_tests,coordinator_tests}.rs`

## T05: Añadir modelos remotos clínicos y estados de operación

**Status:** Done

**Description:** Incorporar las nueve proyecciones, sus claves y modelos exactos, y el estado de operación para permisos de miembros.

**Acceptance criteria:**
- [x] `EntityType` y `RemoteState` cubren 25 tipos totales y `{patientId,section}` para revisión.
- [x] `MemberClinicalPermissionsResponse` se valida como estado de operación, sin nueva proyección `membership`.
- [x] Las 24 acciones nuevas coinciden con `payloadModels` y `accepted-operations.schema.json`.
- [x] Campos desconocidos, claves inválidas y enumerados incorrectos se rechazan de forma controlada.

**Verification:**
- [x] Focused tests: `contract_tests`: 13 passed; modelos remotos y roundtrips cubiertos por la suite de sincronización.
- [x] Build or broader check: `pnpm quality` correcto: 393 pruebas de biblioteca, 5 de persistencia y 1 doc-test; 9 opt-in ignoradas.
- [x] Manual check: nueve proyecciones y estados clínicos/de permisos cotejados con la guía y OpenAPI; no se añadió otra proyección `membership`.

**Dependencies:** T04.

**Files likely touched:**
- `src-tauri/src/components/sync/remote.rs`
- `src-tauri/src/components/sync/adapters/{api,remote_models}.rs`
- `src-tauri/src/tests/components/sync/{contract_tests,remote_tests}.rs`
- Fixtures del consumidor existentes

## C02: Contratos de acceso y sincronización

- [x] Matriz de permisos y migración `0011` verificadas.
- [x] Capturas/cursores conservan alcance y recuperación.
- [x] Veinticuatro acciones y 25 `entityType` tienen fixtures correctas.
- [x] `pnpm quality` correcto y clínica desactivada en producción.
- [x] Continuación hasta T11 autorizada por el usuario junto con C01.

## T06: Crear dominio clínico y errores estables

**Status:** Done

**Description:** Crear el componente `clinical_records` y sus primitivas de dominio, sin dependencias de Tauri, SQLite, HTTP o React.

**Acceptance criteria:**
- [x] Fechas parciales, fuentes, estados clínico/verificación, validez y unidades tienen tipos explícitos.
- [x] `refuted` y `entered-in-error` permanecen separados; ausencia y null conservan su significado.
- [x] Los errores son estables y no incluyen contenido clínico innecesario.

**Verification:**
- [x] Focused tests: precisión temporal, estados, unidades y errores; patches tri-estado cubiertos por casos de aplicación.
- [x] Build or broader check: `cargo test --workspace --locked components::clinical_records`: 11 passed; `cargo check --workspace --all-targets --locked` correcto.
- [x] Manual check: `domain.rs` no depende de Tauri, SQLite, HTTP o React; tiempos se inyectan desde aplicación.

**Dependencies:** C02.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/{mod,domain}.rs`
- `src-tauri/src/components/mod.rs`
- `src-tauri/src/tests/components/clinical_records/`

## T07: Implementar `0012_clinical_records` y repositorio base

**Status:** Done

**Description:** Crear las nueve vistas aceptadas, `clinical_local`, índices y acceso SQLite con aislamiento de ámbito.

**Acceptance criteria:**
- [x] Todas las filas incluyen cuenta, usuario y dispositivo; las vistas no borran intenciones por cascada.
- [x] La migración desde esquema 11 conserva datos y Outbox; un fallo revierte.
- [x] `remove/reset` retira solo vistas del ámbito; reapertura conserva el trabajo.

**Verification:**
- [x] Focused tests: nueve vistas, ámbito, índices, integridad, monotonicidad y rollback de migración desde 11 con Outbox intacto.
- [x] Build or broader check: `cargo test --workspace --locked components::clinical_records`: 11 passed.
- [x] Manual check: migración, cierre y reapertura conservan `clinical_local`; retirar una vista no borra intenciones.

**Dependencies:** T06.

**Files likely touched:**
- `src-tauri/migrations/0012_clinical_records.sql`
- `src-tauri/src/platform/sqlite/mod.rs`
- `src-tauri/src/components/clinical_records/adapters/{mod,outbound}.rs`
- `src-tauri/src/tests/components/clinical_records/repository_tests.rs`

## T08: Implementar el motor de intenciones clínicas

**Status:** Done

**Description:** Implementar la escritura provisional+Outbox, bases de edición, dependencias y consultas fusionadas compartidas por los casos clínicos.

**Acceptance criteria:**
- [x] Cada cambio local y `record_operation` se confirma o revierte en una transacción `IMMEDIATE`.
- [x] Bases aceptadas/locales, hasta ocho dependencias, `NO_CHANGES`, conflicto y dependencia fallida siguen el patrón existente.
- [x] Las lecturas separan aceptado, provisional y operaciones sin exponer payloads sensibles.

**Verification:**
- [x] Focused tests: ediciones sucesivas, rollback, bases antiguas, dependencia, `NO_CHANGES` y reinicio correctos.
- [x] Build or broader check: `pnpm quality` correcto; Clippy sin avisos.
- [x] Manual check: escritura provisional+Outbox sin red, estados separados y recuperación tras reabrir.

**Dependencies:** T07.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/application.rs`
- `src-tauri/src/components/clinical_records/adapters/{outbound,intents}.rs`
- `src-tauri/src/tests/components/clinical_records/{application_tests,test_support}.rs`

## C03: Base clínica local

- [x] Dominio independiente y esquema `0012` verificados.
- [x] Intenciones y Outbox atómicos con consultas separadas.
- [x] `cargo test --workspace --locked components::clinical_records` y `pnpm quality` correctos.
- [x] Continuación hasta T11 autorizada por el usuario junto con C01.

## T09: Perfil clínico

**Status:** Done

**Description:** Implementar `SetPatientSexAtBirth` y consulta del perfil, con versión inicial 0 y datos derivados correctos.

**Acceptance criteria:**
- [x] Sexo y fuente no se infieren; perfil ausente no genera escritura remota.
- [x] Edad se calcula desde nacimiento y fecha del hecho, sin campo editable.
- [x] Permiso `clinicalProfile` se aplica a lectura y escritura.

**Verification:**
- [x] Focused tests: F01/F02, perfil ausente, permiso, edad y secuencia offline cubiertos.
- [x] Build or broader check: `cargo test --workspace --locked components::clinical_records`: 11 passed.
- [x] Manual check: perfil offline reabierto con versión provisional 1 y segunda edición encadenada; Outbox conserva dos operaciones.

**Dependencies:** C03.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/{domain,application}.rs`
- `src-tauri/src/components/clinical_records/adapters/outbound.rs`
- `src-tauri/src/tests/components/clinical_records/`

## T10: Condiciones y revisión

**Status:** Done

**Description:** Implementar crear, editar y anular condiciones, y `SetPatientClinicalSectionReview` para `conditions`.

**Acceptance criteria:**
- [x] Estados clínico/verificación y fechas parciales conservan su significado.
- [x] Lista vacía no equivale a `none_known`; altas/retiradas derivan `has_entries/unknown`.
- [x] `refuted` no equivale a anulación terminal por error.

**Verification:**
- [x] Focused tests: estados, fecha `YYYY-MM`, revisión, dependencias y F03 correctos; `not_recorded` no se envía como revisión explícita.
- [x] Build or broader check: `cargo test --workspace --locked components::clinical_records`: 11 passed.
- [x] Manual check: primera condición deriva `has_entries`; retirar la última deriva `unknown`; lista ordinaria excluye la anulada.

**Dependencies:** T09.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/{domain,application}.rs`
- `src-tauri/src/components/clinical_records/adapters/`
- `src-tauri/src/tests/components/clinical_records/`

## T11: Alergias y revisión

**Status:** Done

**Description:** Implementar crear, editar y anular alergias/intolerancias, y revisión de la sección `allergies`.

**Acceptance criteria:**
- [x] Tipo, sustancia, reacción, fuente y estados se validan según esquema.
- [x] Revisión distingue `not_recorded`, `not_asked`, `unknown`, `none_known` y `has_entries`.
- [x] Listas ordinarias excluyen `entered-in-error` salvo consulta explícita autorizada.

**Verification:**
- [x] Focused tests: tipos, fecha `YYYY`, revisión, anulación, dependencias y permisos correctos.
- [x] Build or broader check: `cargo test --workspace --locked components::clinical_records`: 11 passed; `pnpm quality`, 16 pruebas UI y `pnpm build:desktop` correctos.
- [x] Manual check: lista vacía, `none_known`, `refuted` y `entered-in-error` conservan significados separados.

**Dependencies:** T10.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/{domain,application}.rs`
- `src-tauri/src/components/clinical_records/adapters/`
- `src-tauri/src/tests/components/clinical_records/`

## T12: Atenciones y última visita

**Status:** Todo

**Description:** Implementar crear, editar y anular atenciones, vínculos opcionales con citas y última visita local.

**Acceptance criteria:**
- [ ] Una atención puede existir sin cita y una cita admite varias; no hay ciclo de firma/cierre.
- [ ] Última visita aceptada se deriva de atenciones válidas y provisionales permanecen separados.
- [ ] Completar, cancelar o marcar ausencia no crea ni invalida atenciones.

**Verification:**
- [ ] Focused tests: F04, vínculos, dependencias, validez y última visita.
- [ ] Build or broader check: `cargo test --workspace --locked components::clinical_records components::appointments`.
- [ ] Manual check: ejecutar transiciones de cita sin efecto clínico automático.

**Dependencies:** T11.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/{domain,application}.rs`
- `src-tauri/src/components/clinical_records/adapters/`
- `src-tauri/src/tests/components/clinical_records/`

## T13: Notas

**Status:** Todo

**Description:** Implementar crear, editar y anular notas, independientes o vinculadas a una atención.

**Acceptance criteria:**
- [ ] Cuerpo obligatorio al crear y ediciones con versión esperada.
- [ ] Una nota provisional vinculada conserva la dependencia de su atención.
- [ ] No crea condición, diagnóstico, tratamiento ni última visita.

**Verification:**
- [ ] Focused tests: F05, nota con/sin atención, anulación y dependencias.
- [ ] Build or broader check: `cargo test --workspace --locked components::clinical_records`.
- [ ] Manual check: editar una nota sin producir hechos clínicos derivados.

**Dependencies:** T12.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/{domain,application}.rs`
- `src-tauri/src/components/clinical_records/adapters/`
- `src-tauri/src/tests/components/clinical_records/`

## T14: Antecedentes

**Status:** Todo

**Description:** Implementar crear, editar y anular antecedentes personales, familiares y otros.

**Acceptance criteria:**
- [ ] Categoría, fuente y fecha parcial se conservan; `family` exige `relatedPersonDescription`.
- [ ] Un antecedente familiar no se atribuye como condición del paciente.
- [ ] Vínculos con atención provisional conservan dependencias.

**Verification:**
- [ ] Focused tests: F05, categorías, persona relacionada, fechas y dependencias.
- [ ] Build or broader check: `cargo test --workspace --locked components::clinical_records`.
- [ ] Manual check: antecedente familiar sin efectos automáticos sobre condiciones.

**Dependencies:** T13.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/{domain,application}.rs`
- `src-tauri/src/components/clinical_records/adapters/`
- `src-tauri/src/tests/components/clinical_records/`

## T15: Mediciones y resumen

**Status:** Todo

**Description:** Implementar nueva toma, corrección, anulación, series y resumen por tipo.

**Acceptance criteria:**
- [ ] Nueva toma usa ID nuevo; corrección conserva ID y añade versión.
- [ ] Cinco tipos, unidades fijas, componentes y rangos técnicos siguen el contrato.
- [ ] Series usan `measuredAt`, resumen solo tomas válidas y edad se deriva; sin IMC, percentiles o alertas.

**Verification:**
- [ ] Focused tests: F06/F07, presión parcial, unidades, orden y correcciones.
- [ ] Build or broader check: `cargo test --workspace --locked components::clinical_records`.
- [ ] Manual check: dos tomas y una corrección sin crear un punto vigente duplicado.

**Dependencies:** T14.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/{domain,application}.rs`
- `src-tauri/src/components/clinical_records/adapters/`
- `src-tauri/src/tests/components/clinical_records/`

## T16: Vacunas

**Status:** Todo

**Description:** Implementar registrar, editar y anular vacunas con fuente y precisión de fecha.

**Acceptance criteria:**
- [ ] `administered_here` exige atención válida de la misma ficha y conserva dependencias.
- [ ] `reported` no acredita administración actual y no se crean alergias automáticamente.
- [ ] Campos opcionales y `recordKind` se comportan según esquema.

**Verification:**
- [ ] Focused tests: F08, atención de otro paciente, fuentes, fecha parcial y anulación.
- [ ] Build or broader check: `pnpm quality`.
- [ ] Manual check: vacuna administrada y declarada sin efectos clínicos inferidos.

**Dependencies:** T15.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/{domain,application}.rs`
- `src-tauri/src/components/clinical_records/adapters/`
- `src-tauri/src/tests/components/clinical_records/`

## C04: Veintitrés acciones clínicas offline

- [ ] Las 23 acciones de paciente tienen casos de uso y fixtures contractuales.
- [ ] Permisos, dependencias, ediciones y reapertura están comprobados.
- [ ] F01–F09 tienen evidencia en dominio/aplicación.
- [ ] `pnpm quality` correcto y revisión funcional del usuario antes de T17.

## T17: Implementar los nueve proyectores clínicos

**Status:** Todo

**Description:** Proyectar las nueve entidades aceptadas y componer el proyector clínico en `DesktopProjector`.

**Acceptance criteria:**
- [ ] Upsert, `entered-in-error`, remove y reset escriben solo vistas propias con la transacción recibida.
- [ ] Repeticiones y versiones antiguas no retroceden vistas; estados fuera de ámbito se rechazan.
- [ ] Un fallo revierte grupo, Inbox, vistas y cursor.

**Verification:**
- [ ] Focused tests: proyección por entidad, grupos, duplicados, monotonicidad y rollback.
- [ ] Build or broader check: `cargo test --workspace --locked components::clinical_records tests::components::sync`.
- [ ] Manual check: composición con proyectores existentes sin efectos en Outbox.

**Dependencies:** C04.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/adapters/projector.rs`
- `src-tauri/src/components/projector.rs`
- `src-tauri/src/tests/components/clinical_records/projection_tests.rs`
- `src-tauri/src/tests/components/sync/`

## T18: Conciliar provisionales y recibos

**Status:** Todo

**Description:** Conciliar aceptación parcial, descarga y revisión de operaciones clínicas sin perder trabajo ni revelar contenido.

**Acceptance criteria:**
- [ ] Un provisional se retira solo con recibo aceptado y vista en versión confirmada.
- [ ] Conflictos, rechazos, desconocidos y dependientes conservan ID, contenido y orden.
- [ ] «Por revisar» restringe contenido por sección y diagnóstico no muestra payloads clínicos.

**Verification:**
- [ ] Focused tests: aceptación parcial, conflicto, rechazo, desconocido y permisos de revisión.
- [ ] Build or broader check: `cargo test --workspace --locked components::clinical_records`.
- [ ] Manual check: recibo sin descarga no resuelve provisional ni expone contenido.

**Dependencies:** T17.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/adapters/`
- `src-tauri/src/components/sync/adapters/inbound.rs`
- `src/features/sync/`
- `src-tauri/src/tests/components/clinical_records/reconciliation_tests.rs`

## T19: Completar integración loopback y matriz de sincronización

**Status:** Todo

**Description:** Verificar captura, delta, permisos y recuperación con dos perfiles y servidor sintético.

**Acceptance criteria:**
- [ ] Captura clínica instala solo secciones legibles, fuera de la ventana de citas y sin historias/timeline.
- [ ] Correcciones, anulaciones, respuesta perdida, duplicados, conflicto y grupos vacíos siguen el contrato.
- [ ] `none/read/read_write` se comprueban en captura, delta, resultados y SSE.
- [ ] La activación clínica solo existe en fixtures; producción sigue con `includeClinical=false`.

**Verification:**
- [ ] Focused tests: `clinical_records_integration_tests`, `sync::contract_tests` y `matrix_tests`.
- [ ] Build or broader check: `pnpm quality`.
- [ ] Manual check: matrices S01–S09 y P01–P07 con evidencia y límites.

**Dependencies:** T18.

**Files likely touched:**
- `src-tauri/src/tests/components/sync/clinical_records_integration_tests.rs`
- `src-tauri/src/tests/components/sync/{matrix_tests,contract_tests}.rs`
- Fixtures clínicas del consumidor

## C05: Sincronización clínica completa en entorno sintético

- [ ] S01–S09 y P01–P07 pasan en loopback.
- [ ] Recuperación conserva intenciones y no mezcla alcances.
- [ ] `pnpm quality` correcto y producción sigue administrativa.
- [ ] Revisión y aceptación del usuario antes de T20.

## T20: Implementar consultas clínicas remotas

**Status:** Todo

**Description:** Implementar listas/detalles, historias, cambios de nacimiento, última visita, resumen e historial integrado.

**Acceptance criteria:**
- [ ] Historial filtra fuentes antes de total/página y cada detalle reautoriza su sección.
- [ ] Historias online y estado actual offline se distinguen; ninguna captura finge historias completas.
- [ ] HTTP no mantiene mutex SQLite y un fallo conserva la vista local con su cobertura.

**Verification:**
- [ ] Focused tests: rutas, parámetros, respuestas, permisos, paginación y fallos HTTP loopback.
- [ ] Build or broader check: `cargo test --workspace --locked components::clinical_records`.
- [ ] Manual check: consulta de historia y detalle sin contenido en el historial integrado.

**Dependencies:** C05.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/adapters/{online,api}.rs`
- `src-tauri/src/components/clinical_records/application.rs`
- `src-tauri/src/tests/components/clinical_records/online_tests.rs`

## T21: IPC de perfil, condiciones y alergias

**Status:** Todo

**Description:** Añadir comandos y DTO específicos para lectura y escritura de estas tres secciones.

**Acceptance criteria:**
- [ ] DTO camelCase con `deny_unknown_fields`, bases inequívocas y ámbito derivado de sesión.
- [ ] `none` no devuelve datos, `read` solo lectura y `read_write` acciones permitidas.
- [ ] No existen comandos genéricos de acción, SQL o envoltorio remoto.

**Verification:**
- [ ] Focused tests: serialización, permisos, campos extra, ámbito y errores sin datos sensibles.
- [ ] Build or broader check: `cargo test --workspace --locked components::clinical_records`.
- [ ] Manual check: invocación autorizada y denegada por sección.

**Dependencies:** T20.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/adapters/inbound_*.rs`
- `src-tauri/capabilities/default.json`
- `src-tauri/src/tests/components/clinical_records/ipc_*.rs`

## T22: IPC de atenciones, notas y antecedentes

**Status:** Todo

**Description:** Añadir comandos y consultas para atenciones, notas y antecedentes con dependencias contractuales.

**Acceptance criteria:**
- [ ] Referencias a cita/atención se validan sin permitir cuenta, actor o dispositivo inyectados.
- [ ] Errores y resultados no incluyen contenido clínico innecesario ni estado remoto crudo.
- [ ] Cada comando tiene permiso Tauri específico y casos de denegación.

**Verification:**
- [ ] Focused tests: dependencias, permisos, campos extra, errores y ámbito.
- [ ] Build or broader check: `cargo test --workspace --locked components::clinical_records`.
- [ ] Manual check: invocación de vínculo válido y rechazo de referencia ajena.

**Dependencies:** T21.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/adapters/inbound_*.rs`
- `src-tauri/capabilities/default.json`
- `src-tauri/src/tests/components/clinical_records/ipc_*.rs`

## T23: IPC de mediciones, vacunas e historial; registro completo

**Status:** Todo

**Description:** Completar los comandos restantes, las consultas remotas y su registro en Tauri y TypeScript.

**Acceptance criteria:**
- [ ] Mediciones, vacunas, historial y consultas remotas tienen comandos específicos registrados.
- [ ] `lib.rs`, `build.rs` y `capabilities/default.json` coinciden con los permisos declarados.
- [ ] `src/shared/api/clinical.ts` expone DTO tipados sin reglas clínicas duplicadas.

**Verification:**
- [ ] Focused tests: registro y serialización de todos los comandos.
- [ ] Build or broader check: `pnpm quality` y `pnpm build:desktop`.
- [ ] Manual check: comparar comandos, permisos y cliente TypeScript.

**Dependencies:** T22.

**Files likely touched:**
- `src-tauri/src/{lib.rs,components/clinical_records/adapters/}`
- `src-tauri/{build.rs,capabilities/default.json}`
- `src/shared/api/clinical.ts`
- `src-tauri/src/tests/components/clinical_records/ipc_registration_tests.rs`

## T24: Administrar permisos clínicos del equipo online

**Status:** Todo

**Description:** Implementar lectura de miembros/permisos y `SetMemberClinicalPermissions` como operación online del propietario.

**Acceptance criteria:**
- [ ] La operación usa UUID de usuario y versión de membresía, no la cuenta como `entityKey`.
- [ ] Refresca acceso antes de enviar y sincroniza después de aceptar sin repetir si falla el refresco.
- [ ] No hay Outbox, edición offline ni auto-restauración; asistente no puede cambiar niveles.

**Verification:**
- [ ] Focused tests: owner/assistant, versión, época, aceptación, conflicto y refresco fallido.
- [ ] Build or broader check: `cargo test --workspace --locked components::account` y `pnpm quality`.
- [ ] Manual check: cambio online y recuperación del estado actualizado sin duplicar operación.

**Dependencies:** T23.

**Files likely touched:**
- `src-tauri/src/components/account/{application,domain}.rs`
- `src-tauri/src/components/account/adapters/{online,desktop,inbound}.rs`
- `src-tauri/src/tests/components/account/online_tests.rs`
- `src/shared/api/account.ts`

## C06: Frontera IPC y online

- [ ] Todos los comandos y permisos están registrados y probados.
- [ ] Historial/remotas y `SetMemberClinicalPermissions` respetan autorización y recuperación.
- [ ] `pnpm quality` y `pnpm build:desktop` correctos.
- [ ] Revisión y aceptación del usuario antes de T25.

## T25: Ficha clínica de lectura

**Status:** Todo

**Description:** Crear la ficha clínica y enlazarla desde la ficha administrativa, con lectura por permisos y cobertura.

**Acceptance criteria:**
- [ ] Solo muestra secciones permitidas, estado actual, provisionales, última visita, resumen e historial por referencias.
- [ ] Distingue sin permiso, vacío, no descargado, desactualizado y error.
- [ ] No añade datos clínicos a búsqueda global, diagnóstico o mensajería.

**Verification:**
- [ ] Focused tests: pruebas `node:test` de presentación y estados.
- [ ] Build or broader check: `pnpm build` y `node --test tests/ui/*.test.mjs`.
- [ ] Manual check: lectura con cada nivel, retorno a ficha y navegación por teclado.

**Dependencies:** C06.

**Files likely touched:**
- `src/features/clinical/ClinicalRecordPage.tsx`
- `src/features/clinical/presentation.ts`
- `src/features/patients/PatientRecordPage.tsx`
- `src/App.tsx`
- `tests/ui/clinical-*.test.mjs`

## T26: Editores de perfil, condiciones, alergias, notas y antecedentes

**Status:** Todo

**Description:** Implementar formularios específicos de estas secciones con sus reglas de presentación y recuperación.

**Acceptance criteria:**
- [ ] Fechas parciales, revisión de sección, estados y relaciones usan los DTO contractuales.
- [ ] `read` presenta solo lectura; `read_write` habilita acciones; errores conservan formulario.
- [ ] Cambios sin guardar, foco y retorno son accesibles; React no duplica reglas de Rust.

**Verification:**
- [ ] Focused tests: presentación, validación inmediata y estados de formulario.
- [ ] Build or broader check: `pnpm quality` y `node --test tests/ui/*.test.mjs`.
- [ ] Manual check: crear, editar, anular y cancelar edición con teclado y datos ficticios.

**Dependencies:** T25.

**Files likely touched:**
- `src/features/clinical/`
- `src/shared/api/clinical.ts`
- `tests/ui/clinical-*.test.mjs`

## T27: Editores de atenciones, mediciones y vacunas

**Status:** Todo

**Description:** Implementar formularios con referencias, series y correcciones sin efectos clínicos automáticos.

**Acceptance criteria:**
- [ ] Vínculos con cita/atención conservan dependencias y referencias válidas.
- [ ] Mediciones cubren cinco tipos, presión por componentes y corrección con mismo ID.
- [ ] Vacunas distinguen administrada/declarada; citas no crean atenciones desde la UI.

**Verification:**
- [ ] Focused tests: presentación, referencias, componentes y estados de error.
- [ ] Build or broader check: `pnpm quality` y `node --test tests/ui/*.test.mjs`.
- [ ] Manual check: crear atención y vincular nota/medición/vacuna; recorrer con teclado.

**Dependencies:** T26.

**Files likely touched:**
- `src/features/clinical/`
- `src/shared/api/clinical.ts`
- `tests/ui/clinical-*.test.mjs`

## T28: Configuración de permisos clínicos

**Status:** Todo

**Description:** Añadir una página de equipo limitada a miembros y ocho niveles clínicos, sin gestión general de equipo.

**Acceptance criteria:**
- [ ] Propietario puede editar online con versión y confirmación de consecuencias; asistente solo lee.
- [ ] No existe edición offline ni simulación de aceptación; resultado desconocido conserva identidad.
- [ ] La ruta de configuración y estados de error/actualización son accesibles.

**Verification:**
- [ ] Focused tests: presentación owner/assistant, online/offline y resultado conocido.
- [ ] Build or broader check: `pnpm quality`, `pnpm build:desktop` y `node --test tests/ui/*.test.mjs`.
- [ ] Manual check: recorrido Tauri Windows de permisos y recorridos clínicos principales.

**Dependencies:** T27.

**Files likely touched:**
- `src/features/settings/TeamClinicalSettingsPage.tsx`
- `src/features/settings/SettingsLayout.tsx`
- `src/App.tsx`
- `src/shared/api/account.ts`
- `tests/ui/clinical-*.test.mjs`

## C07: Vertical usable antes de activación

- [ ] Lectura, editores y permisos funcionan con datos sintéticos.
- [ ] `node --test tests/ui/*.test.mjs`, `pnpm quality` y `pnpm build:desktop` correctos.
- [ ] Revisión manual Tauri Windows y estados de permisos/privacidad.
- [ ] Producción sigue con `includeClinical=false`.
- [ ] Revisión y aceptación del usuario antes de T29.

## T29: Activar `includeClinical=true` y recuperar instalaciones existentes

**Status:** Todo

**Description:** Habilitar la captura clínica en composición real y recuperar instalaciones administrativas sin reutilizar un cursor incompatible.

**Acceptance criteria:**
- [ ] La activación solo ocurre después de C07 y solicita captura clínica.
- [ ] Un cursor anterior sin `clinicalSections` fuerza captura nueva, sin mezclar vistas.
- [ ] Vista y `baseCursor` se instalan atómicamente, conservando Outbox, recibos e intenciones.

**Verification:**
- [ ] Focused tests: actualización desde esquema 11/12, captura completa, reinicio y alcance anterior.
- [ ] Build or broader check: `pnpm quality` y `pnpm build:desktop`.
- [ ] Manual check: instalación administrativa previa que activa clínica sin perder trabajo local.

**Dependencies:** C07.

**Files likely touched:**
- `src-tauri/src/components/sync/{snapshot,coordinator}.rs`
- `src-tauri/src/components/identity/desktop.rs`
- `src-tauri/src/tests/components/sync/`
- Configuración/composición del consumidor clínico

## T30: Documentar componentes, operación y evidencia

**Status:** Todo

**Description:** Documentar la implementación final, los comandos opt-in, los límites y la evidencia sin adelantar el cierre.

**Acceptance criteria:**
- [ ] Existe guía de `clinical_records` con propiedad, datos, casos, permisos, proyección, IPC y pruebas.
- [ ] Guías de identidad, sincronización, cuenta, pacientes y desarrollo describen el comportamiento vigente.
- [ ] La especificación no se marca implementada antes de C09 y los límites reales quedan explícitos.

**Verification:**
- [ ] Focused checks: enlaces y correspondencia entre guías y comportamiento.
- [ ] Build or broader check: `git diff --check`.
- [ ] Manual check: un desarrollador puede ejecutar pruebas locales y opt-in siguiendo las guías.

**Dependencies:** T29.

**Files likely touched:**
- `docs/technical/components/clinical-records.md`
- `docs/technical/components/{identity,sync,account,patients}.md`
- `docs/operations/development.md`, `docs/README.md`
- `docs/specifications/desktop-api-v1.3.md`

## C08: Activación revisada

- [ ] Captura clínica en composición y recuperación desde instalación anterior verificadas.
- [ ] Documentación y comandos opt-in revisados.
- [ ] `pnpm quality` y `pnpm build:desktop` correctos.
- [ ] Revisión y aceptación del usuario antes de T31.

## T31: Ejecutar API/OIDC real de desarrollo

**Status:** Todo

**Description:** Ejecutar la matriz real opt-in con datos ficticios y dos perfiles/dispositivos, sin sustituirla por loopback.

**Acceptance criteria:**
- [ ] Activación, captura, escritura/aceptación/descarga por sección, anulaciones/correcciones, conflicto y reapertura pasan contra API real.
- [ ] `none/read/read_write`, cambio de época, duplicados y recuperación de resultado tienen evidencia.
- [ ] Todo límite no forzable queda escrito como pendiente; una prueba ignorada o entorno ausente no cuenta como éxito.

**Verification:**
- [ ] Focused tests: `cargo test --workspace --locked -- --ignored components::clinical_records::development_tests`.
- [ ] Build or broader check: repetir `pnpm quality` después de los ajustes derivados del entorno real.
- [ ] Manual check: login OIDC y revisión de resultados en dos dispositivos/perfiles.

**Dependencies:** C08 y entorno API/OIDC disponible.

**Files likely touched:**
- `src-tauri/src/tests/components/clinical_records/development_tests.rs`
- `docs/operations/development.md`
- Evidencia del plan en `tasks/P-20261116-01-api-v1-3/`

## T32: Ejecutar aceptación final y cerrar evidencia

**Status:** Todo

**Description:** Verificar la entrega final y completar la matriz de aceptación con resultados y límites reales.

**Acceptance criteria:**
- [ ] Calidad, build, pruebas UI y recorrido Tauri Windows pasan sobre la entrega final.
- [ ] C01–C05, P01–P07, F01–F09, S01–S09 y R01–R04 tienen evidencia o pendientes explícitos.
- [ ] No quedan artefactos temporales creados por estas pruebas ni afirmaciones de producción/datos reales.

**Verification:**
- [ ] Focused tests: `node --test tests/ui/*.test.mjs` y matriz final.
- [ ] Build or broader check: `pnpm quality`, `pnpm build:desktop`, `cargo test --workspace --locked` y `git diff --check`.
- [ ] Manual check: activación, offline, reinicio, permisos, conflicto, recuperación y diagnóstico sin filtraciones; revisar `git status`.

**Dependencies:** T31; las comprobaciones no bloqueadas pueden completarse, pero C09 no se cierra si T31 está pendiente.

**Files likely touched:**
- `tasks/P-20261116-01-api-v1-3/`
- `docs/specifications/desktop-api-v1.3.md`
- Documentación de evidencia del plan

## C09: Aceptación de la especificación

- [ ] T31 ejecutada y aprobada contra API/OIDC real, o el plan permanece abierto con el bloqueo explícito.
- [ ] Matriz completa y calidad/build correctos sobre la entrega final.
- [ ] Recorrido manual Windows y límites revisados.
- [ ] Usuario revisa y decide el cierre; sin aceptación, plan y especificación permanecen abiertos.
