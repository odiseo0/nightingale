# Evidence T35 · Guardado compuesto recuperable del control pediátrico

## Cambios realizados

- `src/features/clinical/pediatric-helpers.ts`: serialización/lectura estructurada en campos nativos de atención (`serializePediatricEncounterFields`, `parsePediatricEncounter`) y validación de control, peso (`kg`), vacuna declarada y fecha de próximo control (`validatePediatricVisitDraft`).
- `src/features/clinical/ClinicalPediatricVisitModal.tsx`: formulario accesible con guardado compuesto recuperable por pasos (`completedSteps`: encuentro → medición de peso → vacuna declarada bajo sus permisos respectivos) que conserva los pasos ya guardados al reintentar sin duplicar registros.

## Verificación

- `node --test tests/ui/*.test.mjs`: 151/151 pasaron.
- `cargo test --manifest-path src-tauri/Cargo.toml --workspace --locked`: 500/500 lib + 5/5 `core_persistence` pasaron.
- `pnpm build`: compilación exitosa (0 errores).
