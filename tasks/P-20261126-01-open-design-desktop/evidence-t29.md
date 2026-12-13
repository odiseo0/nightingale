# Evidence T29 · Corrección atómica de estudios diagnósticos

## Cambios realizados

- `src/features/clinical/report-helpers.ts`: generador canónico UUIDv7 (`generateUuidV7`, `isCanonicalUuidV7`) compatible con `canonical_uuid_v7` de Rust y constructor `buildAtomicCorrectionPayload` con resumen de diferencias (sin cambios, modificados, nuevos y omitidos).
- `src/features/clinical/ClinicalReportCorrectionModal.tsx`: formulario modal para editar el conjunto completo de resultados en una sola operación atómica (`correctDiagnosticReport`), con motivo obligatorio, `<fieldset>` por resultado, resumen previo de impacto y enfoque automático en el primer campo inválido.
- `src/features/clinical/ClinicalDiagnosticReportsSection.tsx`: botón `Corregir estudio` en estudios vigentes y aviso claro cuando hay cambios locales pendientes de conciliación tras sincronizar.

## Verificación

- `node --test tests/ui/*.test.mjs`: 142/142 pasaron (validando generación UUIDv7, preservación de `"0"`, cálculo de diff y carga útil atómica en `tests/ui/clinical-reports.test.mjs`).
- `cargo test --manifest-path src-tauri/Cargo.toml --workspace --locked tests::components::clinical_records`: 68/68 pasaron, 0 fallidas.
- `pnpm build`: compilación exitosa (0 errores).
- `git diff --check`: código de salida 0.
