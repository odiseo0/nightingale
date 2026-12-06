# Evidence T32 · Registros de especialidad versionados

## Cambios realizados

- `src/shared/api/clinical.ts`: tipos Stage 3 (`SpecialtyTemplateField`, `SpecialtyTemplateState`, `SpecialtyRecordValue`, `SpecialtyRecordState`) y cliente `listSpecialtyTemplateVersions`.
- `src/features/clinical/specialty-helpers.ts`: resolución exacta `(templateId, templateVersion)` mediante `indexTemplateVersions`, validación tipada de valores (`text`, `number` preservando `0`, `boolean` preservando `false`, `date_partial`) y ordenamiento de registros.
- `src/features/clinical/ClinicalSpecialtySection.tsx`, `ClinicalSpecialtyModals.tsx` y `ClinicalRecordPage.tsx`: creación usando plantillas aceptadas y activas, reapertura y edición conservando la versión aplicada e inmutable de la plantilla incluso tras actualizar a v2 o retirar la plantilla, anulación con motivo obligatorio e historial remoto.

## Verificación

- `cargo test --manifest-path src-tauri/Cargo.toml --workspace --locked tests::components::clinical_records`: 69/69 pasaron, 0 fallidas.
- `node --test tests/ui/*.test.mjs`: 146/146 pasaron.
- `pnpm build`: compilación exitosa (0 errores).
- `git diff --check`: código de salida 0.
