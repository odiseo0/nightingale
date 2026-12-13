# Evidence T31 · Catálogo de plantillas clínicas en Configuración

## Cambios realizados

- `src-tauri/src/components/clinical_records/specialty.rs`, `adapters/inbound_specialty.rs`, `src-tauri/src/lib.rs`, `src-tauri/build.rs`, `src-tauri/capabilities/default.json` y `src-tauri/src/tests/components/clinical_records/ipc_tests.rs`: comando de solo lectura `clinical_list_specialty_template_versions` que devuelve todas las definiciones `(template_id, template_version)` aceptadas en el dispositivo para preservar esquemas históricos tras actualizaciones o retiros.
- `src-tauri/src/tests/components/clinical_records/specialty_tests.rs`: prueba `specialty_template_versions_preserves_historical_definitions_and_enforces_access`.
- `src/features/settings/ClinicalTemplateSettingsPage.tsx`, `src/features/settings/SettingsLayout.tsx` y `src/App.tsx`: ruta `/configuracion/plantillas` ("Plantillas clínicas") con retorno directo al paciente (`?patientId=...&section=...`), estado de instalación local, aviso no bloqueante sin conexión, sincronización explícita (`syncNow`), publicación de nuevas versiones y retiro controlado.

## Verificación

- `cargo test --manifest-path src-tauri/Cargo.toml --workspace --locked tests::components::clinical_records`: 69/69 pasaron, 0 fallidas.
- `node --test tests/ui/*.test.mjs`: 146/146 pasaron (incluyendo `tests/ui/clinical-specialty.test.mjs` y `tests/ui/clinical-product.test.mjs`).
- `pnpm build`: compilación TypeScript y Vite exitosa (0 errores).
- `git diff --check`: código de salida 0.
