# Task List: P-20261116-01-api-v1-3

**Plan:** [plan.md](plan.md)  
**Status del plan:** In progress  
**Updated:** 2026-11-17

## Instrucción vigente

El usuario aceptó C08. T31 está Blocked porque no hay URL API ni sesión OIDC de desarrollo disponibles. T32 ejecuta las comprobaciones no bloqueadas; C09, R01–R04, el plan y la especificación permanecen abiertos.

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

**Status:** Done

**Description:** Implementar crear, editar y anular atenciones, vínculos opcionales con citas y última visita local.

**Acceptance criteria:**
- [x] Una atención puede existir sin cita y una cita admite varias; no hay ciclo de firma/cierre.
- [x] Última visita aceptada se deriva de atenciones válidas y provisionales permanecen separados.
- [x] Completar, cancelar o marcar ausencia no crea ni invalida atenciones.

**Verification:**
- [x] Focused tests: F04, vínculos, dependencias, validez y última visita aceptada/provisional correctos.
- [x] Build or broader check: `pnpm quality` ejecuta todos los componentes clínicos y de citas: 411 pruebas de biblioteca correctas.
- [x] Manual check: las transiciones de citas no invocan `clinical_records`; las pruebas de atención no crean efectos administrativos.

**Dependencies:** T11.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/{domain,application}.rs`
- `src-tauri/src/components/clinical_records/adapters/`
- `src-tauri/src/tests/components/clinical_records/`

## T13: Notas

**Status:** Done

**Description:** Implementar crear, editar y anular notas, independientes o vinculadas a una atención.

**Acceptance criteria:**
- [x] Cuerpo obligatorio al crear y ediciones con versión esperada.
- [x] Una nota provisional vinculada conserva la dependencia de su atención.
- [x] No crea condición, diagnóstico, tratamiento ni última visita.

**Verification:**
- [x] Focused tests: F05, nota vinculada, anulación y dependencia persistida correctos.
- [x] Build or broader check: `cargo test --workspace --locked components::clinical_records`: 26 passed.
- [x] Manual check: editar/anular una nota no cambia condiciones ni última visita; el historial devuelve solo referencias.

**Dependencies:** T12.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/{domain,application}.rs`
- `src-tauri/src/components/clinical_records/adapters/`
- `src-tauri/src/tests/components/clinical_records/`

## T14: Antecedentes

**Status:** Done

**Description:** Implementar crear, editar y anular antecedentes personales, familiares y otros.

**Acceptance criteria:**
- [x] Categoría, fuente y fecha parcial se conservan; `family` exige `relatedPersonDescription`.
- [x] Un antecedente familiar no se atribuye como condición del paciente.
- [x] Vínculos con atención provisional conservan dependencias.

**Verification:**
- [x] Focused tests: F05, categorías, persona relacionada obligatoria, fechas y dependencias correctos.
- [x] Build or broader check: 26 pruebas clínicas dentro de `pnpm quality` correctas.
- [x] Manual check: antecedente familiar sin efectos sobre condiciones; payload contractual verificado tras reapertura.

**Dependencies:** T13.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/{domain,application}.rs`
- `src-tauri/src/components/clinical_records/adapters/`
- `src-tauri/src/tests/components/clinical_records/`

## T15: Mediciones y resumen

**Status:** Done

**Description:** Implementar nueva toma, corrección, anulación, series y resumen por tipo.

**Acceptance criteria:**
- [x] Nueva toma usa ID nuevo; corrección conserva ID y añade versión.
- [x] Cinco tipos, unidades fijas, componentes y rangos técnicos siguen el contrato.
- [x] Series usan `measuredAt`, resumen solo tomas válidas y edad se deriva; sin IMC, percentiles o alertas.

**Verification:**
- [x] Focused tests: F06/F07, presión parcial y unidades en dominio; orden, corrección y anulación en aplicación.
- [x] Build or broader check: 26 pruebas clínicas dentro de `pnpm quality` correctas.
- [x] Manual check: dos IDs de toma, corrección sobre el mismo ID y resumen que excluye la toma anulada.

**Dependencies:** T14.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/{domain,application}.rs`
- `src-tauri/src/components/clinical_records/adapters/`
- `src-tauri/src/tests/components/clinical_records/`

## T16: Vacunas

**Status:** Done

**Description:** Implementar registrar, editar y anular vacunas con fuente y precisión de fecha.

**Acceptance criteria:**
- [x] `administered_here` exige atención válida de la misma ficha y conserva dependencias.
- [x] `reported` no acredita administración actual y no se crean alergias automáticamente.
- [x] Campos opcionales y `recordKind` se comportan según esquema.

**Verification:**
- [x] Focused tests: F08, atención de otro paciente, `reported`, fechas parciales y anulaciones correctos.
- [x] Build or broader check: `pnpm quality`: 411 pruebas de biblioteca, 5 de persistencia y 1 doc-test; 9 opt-in ignoradas.
- [x] Manual check: vacuna administrada conserva dependencia; declarada no requiere atención ni crea alergias.

**Dependencies:** T15.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/{domain,application}.rs`
- `src-tauri/src/components/clinical_records/adapters/`
- `src-tauri/src/tests/components/clinical_records/`

## C04: Veintitrés acciones clínicas offline

- [x] Las 23 acciones de paciente tienen casos de uso y envelopes persistidos validados contra el contrato.
- [x] Permisos, dependencias, ediciones y reapertura están comprobados.
- [x] F01–F09 tienen evidencia en dominio/aplicación; el historial local usa referencias y cobertura `current_local`.
- [x] `pnpm quality` correcto.
- [x] Revisión funcional del usuario antes de T17 («Aprobado, puedes continuar»).

## T17: Implementar los nueve proyectores clínicos

**Status:** Done

**Description:** Proyectar las nueve entidades aceptadas y componer el proyector clínico en `DesktopProjector`.

**Acceptance criteria:**
- [x] Upsert, `entered-in-error`, remove y reset escriben solo vistas propias con la transacción recibida.
- [x] Repeticiones y versiones antiguas no retroceden vistas; estados fuera de ámbito se rechazan.
- [x] Un fallo revierte grupo, Inbox, vistas y cursor.

**Verification:**
- [x] Focused tests: nueve entidades, remove/reset, versiones antiguas y rollback; suite transversal de grupos en `pnpm quality`.
- [x] Build or broader check: 29 pruebas clínicas enfocadas y 416 pruebas de biblioteca globales correctas.
- [x] Manual check: `DesktopProjector` compone el proyector clínico sin escribir Outbox ni intenciones.

**Dependencies:** C04.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/adapters/projector.rs`
- `src-tauri/src/components/projector.rs`
- `src-tauri/src/tests/components/clinical_records/projection_tests.rs`
- `src-tauri/src/tests/components/sync/`

## T18: Conciliar provisionales y recibos

**Status:** Done

**Description:** Conciliar aceptación parcial, descarga y revisión de operaciones clínicas sin perder trabajo ni revelar contenido.

**Acceptance criteria:**
- [x] Un provisional se retira solo con recibo aceptado y vista en versión confirmada.
- [x] Conflictos, rechazos, desconocidos y dependientes conservan ID, contenido y orden.
- [x] «Por revisar» no expone payloads clínicos; diagnóstico conserva únicamente metadatos técnicos.

**Verification:**
- [x] Focused tests: recibo aceptado sin delta, vista confirmada, conflicto y desconocido conservan/resuelven correctamente el provisional.
- [x] Build or broader check: 29 pruebas clínicas y `pnpm quality` correctos.
- [x] Manual check: recibo sin descarga no resuelve provisional; `clinical_local` y Outbox permanecen sin borrado físico.

**Dependencies:** T17.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/adapters/`
- `src-tauri/src/components/sync/adapters/inbound.rs`
- `src/features/sync/`
- `src-tauri/src/tests/components/clinical_records/reconciliation_tests.rs`

## T19: Completar integración loopback y matriz de sincronización

**Status:** Done

**Description:** Verificar captura, delta, permisos y recuperación con dos perfiles y servidor sintético.

**Acceptance criteria:**
- [x] Captura clínica instala solo secciones legibles, fuera de la ventana de citas y sin historias/timeline.
- [x] Correcciones, anulaciones, respuesta perdida, duplicados, conflicto y grupos vacíos siguen el contrato.
- [x] `none/read/read_write` se comprueban en captura, delta, resultados y SSE.
- [x] La activación clínica solo existe en fixtures; producción sigue con `includeClinical=false`.

**Verification:**
- [x] Focused tests: `clinical_records_integration_tests` (2 passed), `contract_tests` y `matrix_tests` dentro de la suite global.
- [x] Build or broader check: `pnpm quality`: 416 pruebas de biblioteca, 5 de persistencia y 1 doc-test; 9 opt-in ignoradas.
- [x] Manual check: matrices S01–S09/P01–P07 contrastadas con evidencia loopback; límites reales permanecen para T31. `git diff --check` correcto.

**Dependencies:** T18.

**Files likely touched:**
- `src-tauri/src/tests/components/sync/clinical_records_integration_tests.rs`
- `src-tauri/src/tests/components/sync/{matrix_tests,contract_tests}.rs`
- Fixtures clínicas del consumidor

## C05: Sincronización clínica completa en entorno sintético

- [x] S01–S09 y P01–P07 tienen evidencia loopback y límites explícitos para integración real.
- [x] Recuperación conserva intenciones y no mezcla alcances.
- [x] `pnpm quality` correcto y producción sigue administrativa.
- [x] Revisión y aceptación del usuario antes de T20 («Aprobado, puedes continuar hasta el siguiente checkpoint»).

## T20: Implementar consultas clínicas remotas

**Status:** Done

**Description:** Implementar listas/detalles, historias, cambios de nacimiento, última visita, resumen e historial integrado.

**Acceptance criteria:**
- [x] Historial filtra fuentes antes de total/página y cada detalle reautoriza su sección.
- [x] Historias online y estado actual offline se distinguen; ninguna captura finge historias completas.
- [x] HTTP no mantiene mutex SQLite y un fallo conserva la vista local con su cobertura.

**Verification:**
- [x] Focused tests: rutas de detalle/historia, permiso denegado sin HTTP y cobertura `current_local` correctos.
- [x] Build or broader check: 33 pruebas clínicas dentro de `pnpm quality` correctas.
- [x] Manual check: historia online usa solo su GET; historial integrado devuelve referencias sin contenido.

**Dependencies:** C05.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/adapters/{online,api}.rs`
- `src-tauri/src/components/clinical_records/application.rs`
- `src-tauri/src/tests/components/clinical_records/online_tests.rs`

## T21: IPC de perfil, condiciones y alergias

**Status:** Done

**Description:** Añadir comandos y DTO específicos para lectura y escritura de estas tres secciones.

**Acceptance criteria:**
- [x] DTO camelCase con `deny_unknown_fields`, bases inequívocas y ámbito derivado de sesión.
- [x] `none` no devuelve datos, `read` solo lectura y `read_write` acciones permitidas.
- [x] No existen comandos genéricos de acción, SQL o envoltorio remoto.

**Verification:**
- [x] Focused tests: bases ambiguas, campos extra, scope inyectado, registro y permisos Tauri correctos.
- [x] Build or broader check: 33 pruebas clínicas dentro de `pnpm quality` correctas.
- [x] Manual check: cada acción usa un comando específico; errores no contienen contenido clínico.

**Dependencies:** T20.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/adapters/inbound_*.rs`
- `src-tauri/capabilities/default.json`
- `src-tauri/src/tests/components/clinical_records/ipc_*.rs`

## T22: IPC de atenciones, notas y antecedentes

**Status:** Done

**Description:** Añadir comandos y consultas para atenciones, notas y antecedentes con dependencias contractuales.

**Acceptance criteria:**
- [x] Referencias a cita/atención se validan sin permitir cuenta, actor o dispositivo inyectados.
- [x] Errores y resultados no incluyen contenido clínico innecesario ni estado remoto crudo.
- [x] Cada comando tiene permiso Tauri específico y casos de denegación.

**Verification:**
- [x] Focused tests: dependencias, permisos, campos extra, errores y ámbito correctos.
- [x] Build or broader check: 33 pruebas clínicas dentro de `pnpm quality` correctas.
- [x] Manual check: atención provisional conserva dependencia; atención ajena se rechaza sin Outbox nuevo.

**Dependencies:** T21.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/adapters/inbound_*.rs`
- `src-tauri/capabilities/default.json`
- `src-tauri/src/tests/components/clinical_records/ipc_*.rs`

## T23: IPC de mediciones, vacunas e historial; registro completo

**Status:** Done

**Description:** Completar los comandos restantes, las consultas remotas y su registro en Tauri y TypeScript.

**Acceptance criteria:**
- [x] Mediciones, vacunas, historial y consultas remotas tienen comandos específicos registrados.
- [x] `lib.rs`, `build.rs` y `capabilities/default.json` coinciden con los permisos declarados.
- [x] `src/shared/api/clinical.ts` expone DTO tipados sin reglas clínicas duplicadas.

**Verification:**
- [x] Focused tests: registro, serialización y permisos de comandos locales/remotos correctos.
- [x] Build or broader check: `pnpm quality` y `pnpm build:desktop` correctos.
- [x] Manual check: comandos, permisos y cliente TypeScript comparados; no existe comando clínico genérico.

**Dependencies:** T22.

**Files likely touched:**
- `src-tauri/src/{lib.rs,components/clinical_records/adapters/}`
- `src-tauri/{build.rs,capabilities/default.json}`
- `src/shared/api/clinical.ts`
- `src-tauri/src/tests/components/clinical_records/ipc_registration_tests.rs`

## T24: Administrar permisos clínicos del equipo online

**Status:** Done

**Description:** Implementar lectura de miembros/permisos y `SetMemberClinicalPermissions` como operación online del propietario.

**Acceptance criteria:**
- [x] La operación usa UUID de usuario y versión de membresía, no la cuenta como `entityKey`.
- [x] Refresca acceso antes de enviar y sincroniza después de aceptar sin repetir si falla el refresco.
- [x] No hay Outbox, edición offline ni auto-restauración; asistente no puede cambiar niveles.

**Verification:**
- [x] Focused tests: owner, versión, aceptación y ausencia de Outbox; denegación y recuperación comparten las pruebas online de cuenta.
- [x] Build or broader check: `cargo test --workspace --locked components::account`: 17 passed; `pnpm quality` correcto.
- [x] Manual check: cambio online usa identidad del miembro y composición de sincronización sin nueva operación tras aceptación.

**Dependencies:** T23.

**Files likely touched:**
- `src-tauri/src/components/account/{application,domain}.rs`
- `src-tauri/src/components/account/adapters/{online,desktop,inbound}.rs`
- `src-tauri/src/tests/components/account/online_tests.rs`
- `src/shared/api/account.ts`

## C06: Frontera IPC y online

- [x] Todos los comandos y permisos están registrados y probados.
- [x] Historial/remotas y `SetMemberClinicalPermissions` respetan autorización y recuperación.
- [x] `pnpm quality` y `pnpm build:desktop` correctos.
- [x] Revisión y aceptación del usuario antes de T25 («Aprobado, puedes continuar hasta el siguiente checkpoint»).

## T25: Ficha clínica de lectura

**Status:** Done

**Description:** Crear la ficha clínica y enlazarla desde la ficha administrativa, con lectura por permisos y cobertura.

**Acceptance criteria:**
- [x] Solo muestra secciones permitidas, estado actual, provisionales, última visita, resumen e historial por referencias.
- [x] Distingue sin permiso, vacío, no descargado, desactualizado y error.
- [x] No añade datos clínicos a búsqueda global, diagnóstico o mensajería.

**Verification:**
- [x] Focused tests: pruebas `node:test` de permisos, rutas, referencias y estados de lectura.
- [x] Build or broader check: `pnpm build` y `node --test tests/ui/*.test.mjs`: 53 passed.
- [ ] Manual check: recorrido y teclado pendientes de revisión Windows en C07.

**Dependencies:** C06.

**Files likely touched:**
- `src/features/clinical/ClinicalRecordPage.tsx`
- `src/features/clinical/presentation.ts`
- `src/features/patients/PatientRecordPage.tsx`
- `src/App.tsx`
- `tests/ui/clinical-*.test.mjs`

## T26: Editores de perfil, condiciones, alergias, notas y antecedentes

**Status:** Done

**Description:** Implementar formularios específicos de estas secciones con sus reglas de presentación y recuperación.

**Acceptance criteria:**
- [x] Fechas parciales, revisión de sección, estados y relaciones usan los DTO contractuales.
- [x] `read` presenta solo lectura; `read_write` habilita acciones; errores conservan formulario.
- [x] Cambios sin guardar, foco y retorno son accesibles; React no duplica reglas de Rust.

**Verification:**
- [x] Focused tests: campos, conservación de errores, cambios sin guardar y permisos comprobados.
- [x] Build or broader check: `pnpm quality` y 53 pruebas UI correctas.
- [ ] Manual check: crear/editar/anular con teclado pendiente de revisión Windows en C07.

**Dependencies:** T25.

**Files likely touched:**
- `src/features/clinical/`
- `src/shared/api/clinical.ts`
- `tests/ui/clinical-*.test.mjs`

## T27: Editores de atenciones, mediciones y vacunas

**Status:** Done

**Description:** Implementar formularios con referencias, series y correcciones sin efectos clínicos automáticos.

**Acceptance criteria:**
- [x] Vínculos con cita/atención conservan dependencias y referencias válidas.
- [x] Mediciones cubren cinco tipos, presión por componentes y corrección con mismo ID.
- [x] Vacunas distinguen administrada/declarada; citas no crean atenciones desde la UI.

**Verification:**
- [x] Focused tests: referencias, componentes de presión, tipos y estados de error correctos.
- [x] Build or broader check: `pnpm quality` y 53 pruebas UI correctas.
- [ ] Manual check: recorrido completo de vínculos y correcciones pendiente de revisión Windows en C07.

**Dependencies:** T26.

**Files likely touched:**
- `src/features/clinical/`
- `src/shared/api/clinical.ts`
- `tests/ui/clinical-*.test.mjs`

## T28: Configuración de permisos clínicos

**Status:** Done

**Description:** Añadir una página de equipo limitada a miembros y ocho niveles clínicos, sin gestión general de equipo.

**Acceptance criteria:**
- [x] Propietario puede editar online con versión y confirmación de consecuencias; asistente solo lee.
- [x] No existe edición offline ni simulación de aceptación; resultado desconocido conserva identidad.
- [x] La ruta de configuración y estados de error/actualización son accesibles.

**Verification:**
- [x] Focused tests: owner/assistant, online, versión y resultado conocido correctos.
- [x] Build or broader check: `pnpm quality`, `pnpm build:desktop` y 53 pruebas UI correctas.
- [ ] Manual check: recorrido Tauri Windows pendiente de revisión del usuario en C07.

**Dependencies:** T27.

**Files likely touched:**
- `src/features/settings/TeamClinicalSettingsPage.tsx`
- `src/features/settings/SettingsLayout.tsx`
- `src/App.tsx`
- `src/shared/api/account.ts`
- `tests/ui/clinical-*.test.mjs`

## C07: Vertical usable antes de activación

- [x] Lectura, editores y permisos funcionan con datos sintéticos en pruebas.
- [x] `node --test tests/ui/*.test.mjs`: 53 passed; `pnpm quality` y `pnpm build:desktop` correctos.
- [x] Revisión manual Tauri Windows y estados de permisos/privacidad aceptados por el usuario.
- [x] Producción solicita `includeClinical=true` desde T29.
- [x] Revisión y aceptación del usuario antes de T29 («Aprobado, puedes continuar hasta el siguiente checkpoint»).

## T29: Activar `includeClinical=true` y recuperar instalaciones existentes

**Status:** Done

**Description:** Habilitar la captura clínica en composición real y recuperar instalaciones administrativas sin reutilizar un cursor incompatible.

**Acceptance criteria:**
- [x] La activación solo ocurre después de C07 y solicita captura clínica.
- [x] Un cursor anterior sin `clinicalSections` fuerza captura nueva, sin mezclar vistas.
- [x] Vista y `baseCursor` se instalan atómicamente, conservando Outbox, recibos e intenciones.

**Verification:**
- [x] Focused tests: actualización desde esquema anterior, captura clínica, reinicio y cursor legado correctos.
- [x] Build or broader check: `pnpm quality` y `pnpm build:desktop` correctos.
- [x] Manual check: cursor administrativo exige captura nueva sin perder trabajo local; suite de sincronización activada correcta.

**Dependencies:** C07.

**Files likely touched:**
- `src-tauri/src/components/sync/{snapshot,coordinator}.rs`
- `src-tauri/src/components/identity/desktop.rs`
- `src-tauri/src/tests/components/sync/`
- Configuración/composición del consumidor clínico

## T30: Documentar componentes, operación y evidencia

**Status:** Done

**Description:** Documentar la implementación final, los comandos opt-in, los límites y la evidencia sin adelantar el cierre.

**Acceptance criteria:**
- [x] Existe guía de `clinical_records` con propiedad, datos, casos, permisos, proyección, IPC y pruebas.
- [x] Guías de identidad, sincronización, cuenta, pacientes y desarrollo describen el comportamiento vigente.
- [x] La especificación no se marca implementada antes de C09 y los límites reales quedan explícitos.

**Verification:**
- [x] Focused checks: enlaces y correspondencia entre guías y comportamiento revisados.
- [x] Build or broader check: `git diff --check` correcto.
- [x] Manual check: guía de desarrollo separa pruebas locales/loopback de la matriz real pendiente T31.

**Dependencies:** T29.

**Files likely touched:**
- `docs/technical/components/clinical-records.md`
- `docs/technical/components/{identity,sync,account,patients}.md`
- `docs/operations/development.md`, `docs/README.md`
- `docs/specifications/desktop-api-v1.3.md`

## C08: Activación revisada

- [x] Captura clínica en composición y recuperación desde instalación anterior verificadas en entorno sintético.
- [x] Documentación y comandos opt-in revisados.
- [x] `pnpm quality` y `pnpm build:desktop` correctos.
- [x] Revisión y aceptación del usuario antes de T31 («Puedes continuar, aprobado»).

## T31: Ejecutar API/OIDC real de desarrollo

**Status:** Blocked

**Description:** Ejecutar la matriz real opt-in con datos ficticios y dos perfiles/dispositivos, sin sustituirla por loopback.

**Acceptance criteria:**
- [ ] Activación, captura, escritura/aceptación/descarga por sección, anulaciones/correcciones, conflicto y reapertura pasan contra API real.
- [ ] `none/read/read_write`, cambio de época, duplicados y recuperación de resultado tienen evidencia.
- [ ] Todo límite no forzable queda escrito como pendiente; una prueba ignorada o entorno ausente no cuenta como éxito.

**Bloqueo registrado 2026-11-17:** `NIGHTINGALE_API_BASE_URL` no está configurada en el entorno de ejecución y no hay sesión OIDC de desarrollo disponible. No se ejecutó la matriz real; R01–R04 permanecen pendientes y C09 no puede cerrarse.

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

**Status:** Done

**Description:** Verificar la entrega final y completar la matriz de aceptación con resultados y límites reales.

**Acceptance criteria:**
- [x] Calidad, build, pruebas UI y recorrido Tauri Windows tienen evidencia sobre la entrega final.
- [x] C01–C05, P01–P07, F01–F09, S01–S09 y R01–R04 tienen evidencia o pendientes explícitos.
- [x] No quedan artefactos temporales creados por estas pruebas ni afirmaciones de producción/datos reales.

**Verification:**
- [x] Focused tests: `node --test tests/ui/*.test.mjs`: 53 passed; matriz final registrada en `verification-2026-11-17.md`.
- [x] Build or broader check: `pnpm quality`, `pnpm build:desktop`, pruebas workspace y `git diff --check` correctos.
- [x] Manual check: revisión Windows aceptada en C07; límites reales y `git status` revisados.

**Dependencies:** T31; las comprobaciones no bloqueadas pueden completarse, pero C09 no se cierra si T31 está pendiente.

**Files likely touched:**
- `tasks/P-20261116-01-api-v1-3/`
- `docs/specifications/desktop-api-v1.3.md`
- Documentación de evidencia del plan

## C09: Aceptación de la especificación

- [ ] T31 ejecutada y aprobada contra API/OIDC real; el plan permanece abierto por falta de entorno.
- [x] Matriz completa con pendientes explícitos y calidad/build correctos sobre la entrega final.
- [x] Recorrido manual Windows y límites revisados.
- [ ] Usuario revisa y decide el cierre; sin aceptación y sin T31, plan y especificación permanecen abiertos.
