# Evidence T33 · Odontograma FDI, hallazgos y actuaciones

## Cambios realizados

- `src/shared/api/clinical.ts`: tipos Stage 3 (`DentalFindingState`, `DentalTreatmentState` y enumeraciones FDI/superficies/estados).
- `src/features/clinical/specialty-helpers.ts`: cuadrantes FDI permanentes (11–48) y temporales (51–85), validación `isValidToothFdi`, detección previa de duplicados activos y selector geométrico `pickSpatialNeighbor` siguiendo **Modern Web Guidance (`spatial-navigation`)**.
- `src/features/clinical/ClinicalDentalSection.tsx`, `ClinicalDentalModals.tsx` y `ClinicalRecordPage.tsx`: selector de dentición permanente/temporal, cuadrícula FDI con `tabIndex` itinerante y navegación por flechas sin bloquear el desplazamiento nativo en los bordes, resumen de piezas activas, panel de pieza con hallazgos, resolución distinta de anulación y actuaciones vinculadas (`planned` → `performed` con fecha obligatoria).
- `src/App.css`: estilos `.chart-dental`, `.chart-dental-grid`, `.chart-teeth` y `.chart-tooth-found` alineados con `prototype-v2/clinical.css` y `DESIGN-RULES.md`.

## Verificación

- `cargo test --manifest-path src-tauri/Cargo.toml --workspace --locked tests::components::clinical_records`: 69/69 pasaron, 0 fallidas.
- `node --test tests/ui/*.test.mjs`: 146/146 pasaron.
- `pnpm build`: compilación exitosa (0 errores).
- `git diff --check`: código de salida 0.
