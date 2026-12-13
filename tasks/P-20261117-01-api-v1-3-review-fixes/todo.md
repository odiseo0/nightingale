# Task List: P-20261117-01-api-v1-3-review-fixes

**Plan:** [plan.md](plan.md)  
**Status del plan:** Approved; C01 aprobado el 2026-11-17  
**Updated:** 2026-11-17

## Instrucción vigente

T01–T07 y C01 están completas y aprobadas el 2026-11-17. El usuario autorizó la continuación pero pidió no iniciar nada todavía: `P-20261116-01-api-v1-3/T12` permanece sin comenzar hasta una orden explícita de inicio.

**Orden:** `T01 → T02 → T03 → T04 → T05 → T06 → T07 → C01`.  
**Responsable de integración:** un único responsable para los contratos internos compartidos.  
**Reglas comunes:** conservar el trabajo existente y los artefactos generados; no añadir dependencias ni migraciones; usar solo datos ficticios; aplicar `$minimal-code` antes de código y `$docs-first-framework-code` cuando corresponda.  
**Activación:** `includeClinical=false` permanece vigente.  
**Bloqueo posterior:** C01 aprobado; `P-20261116-01-api-v1-3/T12` no comenzará hasta que el usuario ordene el inicio.

## T01: Compatibilidad de capturas administrativas

**Status:** Done

**Description:** Aceptar la forma contractual de `SnapshotResponse` sin `clinicalSections` y recuperar correctamente una captura iniciada con el formato anterior de metadatos.

**Acceptance criteria:**
- [x] Una respuesta sin `clinicalSections` se interpreta como alcance clínico vacío y una respuesta con secciones no vacías sigue rechazándose mientras `includeClinical=false`.
- [x] Un `SyncWindow` anterior válido produce `RecoveryRequired` en `Resume` y permite que el coordinador ejecute `Restart`; los metadatos corruptos no se confunden con ese formato anterior.
- [x] El reinicio descarta únicamente staging y conserva Outbox, recibos, conflictos e intenciones.

**Verification:**
- [x] Focused tests: deserialización sin `clinicalSections`, secciones incompatibles, Resume/Restart anterior y metadatos corruptos.
- [x] Build or broader check: `cargo test --workspace --locked tests::components::sync::snapshot_tests`.
- [x] Manual check: comparar Outbox e intenciones antes/después de la recuperación y confirmar `includeClinical=false`.

**Resultados 2026-11-17:** `snapshot_tests`: 11 passed (3 nuevos: `response_without_clinical_sections_means_empty_scope_and_non_empty_sections_are_rejected`, `legacy_window_metadata_requires_recovery_and_restart_keeps_outbox_and_intentions`, `corrupt_window_metadata_is_rejected_not_recovered`). Suite `tests::components::sync`: 70 passed, 0 failed, 3 ignored (opt-in, no contadas).

**Dependencies:** Ninguna; requiere autorización de inicio de implementación.

**Files likely touched:**
- `src-tauri/src/components/sync/snapshot.rs`
- `src-tauri/src/tests/components/sync/snapshot_tests.rs`
- `src-tauri/src/tests/components/sync/coordinator_tests.rs`, si hace falta probar el ciclo completo

## T02: Identidad y base correctas de las revisiones

**Status:** Done

**Description:** Aislar revisiones por `{patientId, section}` y resolver sus bases sobre la vista de revisión, manteniendo el `entityKey` remoto por paciente.

**Acceptance criteria:**
- [x] El permiso `Section` queda separado del destino de almacenamiento usado por la mutación; `set_review` resuelve bases sobre `clinical_section_review_view`.
- [x] Lecturas aceptadas e intenciones filtran paciente y sección; las intenciones existentes se leen mediante `draft.section` sin migración.
- [x] El estado devuelto o editado coincide con la sección autorizada; `none/read/read_write` se aplican sin lectura cruzada.
- [x] Primera escritura, edición local encadenada, base aceptada y reapertura conservan versiones y dependencias correctas.

**Verification:**
- [x] Focused tests: dos secciones del mismo paciente, segunda edición, base aceptada, reapertura, permisos y revocación de una sección.
- [x] Build or broader check: `cargo test --workspace --locked components::clinical_records`.
- [x] Manual check: `SetPatientClinicalSectionReview` conserva `entityKey=<patient UUID>` y `dependsOn` en la segunda edición.

**Resultados 2026-11-17:** 13 passed (2 nuevos: `reviews_are_isolated_per_section_and_chain_local_and_accepted_bases`, `a_revoked_section_cannot_be_reached_through_the_other_section`).

**Dependencies:** T01.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/application.rs`
- `src-tauri/src/components/clinical_records/stage_one.rs`
- `src-tauri/src/components/clinical_records/adapters/outbound.rs`
- `src-tauri/src/tests/components/clinical_records/`

## T03: Payloads válidos para fuente clínica

**Status:** Done

**Description:** Impedir `sourceType:null` en nuevas operaciones de perfil y revisión, aplicando el default contractual sin inferir fuentes ni reescribir operaciones anteriores.

**Acceptance criteria:**
- [x] La ausencia de `source` produce el default contractual `unknown` en los nuevos payloads y drafts coherentes.
- [x] `SetPatientSexAtBirth` y `SetPatientClinicalSectionReview` no generan `sourceType:null`; borrar sexo funciona con fuente explícita u omitida.
- [x] El `null` permitido en respuestas conserva su significado y no se confunde con el payload de escritura.
- [x] Operaciones antiguas conservan ID, payload, acción y dependencias para revisión.

**Verification:**
- [x] Focused tests: borrado de sexo, fuente explícita/omitida, revisión sin fuente y preservación de una operación anterior inválida.
- [x] Build or broader check: `cargo test --workspace --locked components::clinical_records`.
- [x] Manual check: inspeccionar los payloads nuevos en Outbox y comparar su forma con `accepted-operations.schema.json`.

**Resultados 2026-11-17:** 15 passed (2 nuevos: `clinical_writes_default_missing_source_to_unknown_and_never_serialize_null`, `legacy_operations_with_null_source_are_preserved_byte_for_byte`).

**Dependencies:** T02.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/stage_one.rs`
- `src-tauri/src/tests/components/clinical_records/stage_one_tests.rs`
- `src-tauri/src/tests/components/clinical_records/application_tests.rs`, si cubre preservación

## T04: Derivación de revisiones aislada por entidad

**Status:** Done

**Description:** Filtrar las intenciones incluidas en listas y derivaciones por el `entity_type` esperado, sin alterar las reglas de revisión por sección.

**Acceptance criteria:**
- [x] `list_ids` recibe y aplica el `entity_type` esperado además de cuenta, usuario, dispositivo y paciente.
- [x] Una intención de perfil, alergia u otra entidad no cambia la revisión de condiciones.
- [x] Primera entrada pertinente deriva `has_entries` y retirar la última deriva `unknown`; lista vacía no equivale a `none_known`.

**Verification:**
- [x] Focused tests: intenciones de varias secciones para un paciente, lista vacía, primera entrada y retirada de la última.
- [x] Build or broader check: `cargo test --workspace --locked components::clinical_records`.
- [x] Manual check: revisiones de condiciones y alergias permanecen independientes con trabajo local mezclado.

**Resultados 2026-11-17:** 16 passed (nuevo: `review_derivation_is_isolated_per_entity_and_tracks_the_last_entry`).

**Dependencies:** T03.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/adapters/outbound.rs`
- `src-tauri/src/components/clinical_records/application.rs`
- `src-tauri/src/components/clinical_records/stage_one.rs`
- `src-tauri/src/tests/components/clinical_records/`

## T05: Invariantes de patches y texto

**Status:** Done

**Description:** Aplicar la misma validación de fechas en construcción y deserialización, y rechazar cualquier texto presente vacío tras `trim` sin modificar su contenido.

**Acceptance criteria:**
- [x] `ClinicalDate` valida `YYYY`, `YYYY-MM` y `YYYY-MM-DD` también al deserializar patches y vistas locales.
- [x] Fechas inexistentes o con formato incorrecto no generan intención ni Outbox.
- [x] Nombre, sustancia, reacción y motivos de corrección presentes no pueden quedar vacíos tras `trim` en create/update/invalidate.
- [x] Los valores válidos conservan fecha, precisión y contenido original.

**Verification:**
- [x] Focused tests: `2026-02-30`, formatos parciales válidos, cadenas vacías/con espacios y rollback sin nuevas filas.
- [x] Build or broader check: `cargo test --workspace --locked components::clinical_records`.
- [x] Manual check: el payload válido conserva los textos y fechas sin normalizaciones no contratadas.

**Resultados 2026-11-17:** 19 passed (nuevos: `clinical_date_deserialization_applies_the_same_validation_as_parse`, `present_text_may_not_be_blank_but_content_is_never_modified`, `invalid_dates_and_blank_texts_are_rejected_without_new_intentions`).

**Dependencies:** T04.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/domain.rs`
- `src-tauri/src/components/clinical_records/stage_one.rs`
- `src-tauri/src/tests/components/clinical_records/domain_tests.rs`
- `src-tauri/src/tests/components/clinical_records/stage_one_tests.rs`

## T06: Anulación terminal

**Status:** Done

**Description:** Impedir cualquier actualización o nueva anulación de condiciones y alergias que ya estén en `entered-in-error`.

**Acceptance criteria:**
- [x] Update e invalidate sobre una entidad terminal devuelven `INVALID_STATE_TRANSITION` antes de escribir Outbox.
- [x] Un patch no puede reabrir una entidad cambiando su verificación desde `entered-in-error`.
- [x] Draft, Outbox, versiones y dependencias anteriores permanecen intactos tras el rechazo.
- [x] `refuted` conserva un significado editable y separado de `entered-in-error`.

**Verification:**
- [x] Focused tests: estado terminal aceptado y provisional, update/invalidate posteriores y `refuted` editable.
- [x] Build or broader check: `cargo test --workspace --locked components::clinical_records`.
- [x] Manual check: el intento rechazado no añade operación ni cambia el estado visible.


**Dependencies:** T05.

**Files likely touched:**
- `src-tauri/src/components/clinical_records/stage_one.rs`
- `src-tauri/src/tests/components/clinical_records/stage_one_tests.rs`

## T07: Contrato de las mutaciones reales y cierre

**Status:** Done

**Description:** Validar contra el esquema los envelopes realmente generados por los casos de uso y completar la evidencia transversal antes del checkpoint.

**Acceptance criteria:**
- [x] Las ocho acciones implementadas validan acción, `entityKey`, versión, dependencias y payload persistidos en Outbox contra el esquema aceptado.
- [x] El comprobador JSON Schema existente se reutiliza sin duplicar su implementación ni editar los artefactos del contrato.
- [x] Los casos límite T01–T06, reapertura y conservación de operaciones antiguas tienen regresiones.
- [x] Los checklists reflejan resultados reales y T12 permanece bloqueada hasta revisión de C01.

**Verification:**
- [x] Focused tests: envelopes reales de sexo, crear/editar/anular condición, revisión y crear/editar/anular alergia.
- [x] Build or broader check: comandos transversales de C01 completos.
- [x] Manual check: no hay cambios en IPC, UI, dependencias, migraciones, `includeClinical` ni archivos generados del contrato.

**Resultados 2026-11-17:** 22 passed (nuevo: `the_eight_clinical_actions_persist_contract_valid_envelopes`, valida los 8 envelopes reales contra `accepted-operations.schema.json` reutilizando `check`).

**Dependencies:** T06.

**Files likely touched:**
- `src-tauri/src/tests/components/clinical_records/`
- `src-tauri/src/tests/components/sync/contract_tests.rs` o soporte de pruebas existente para reutilizar el comprobador
- `tasks/P-20261117-01-api-v1-3-review-fixes/todo.md`

## C01: Revisión de correcciones antes de T12

- [ ] T01–T07 están completas y cada observación del code review tiene una regresión específica.
- [ ] `cargo test --workspace --locked components::clinical_records` correcto.
- [ ] `cargo test --workspace --locked tests::components::sync` correcto.
- [ ] `pnpm quality` correcto; las pruebas opt-in ignoradas no se cuentan como éxito.
- [ ] `node --test tests/ui/*.test.mjs` correcto.
- [ ] `pnpm build:desktop` correcto.
- [ ] `git diff --check` sin errores y `git status --short` revisado sin artefactos temporales.
- [ ] Revisión manual confirma aislamiento por sección, payloads válidos, recuperación sin pérdida y `includeClinical=false`.
- [ ] El usuario revisa los resultados y autoriza explícitamente continuar con `P-20261116-01-api-v1-3/T12`.
