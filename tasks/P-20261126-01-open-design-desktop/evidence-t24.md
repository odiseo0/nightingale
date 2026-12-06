# T24 · Connect clinical measurements — Evidence

- **Date**: 2026-12-06
- **Implementation**:
  - `src-tauri/src/components/clinical_records/adapters/inbound.rs`, `src-tauri/src/lib.rs`, `src-tauri/build.rs`, `src-tauri/capabilities/default.json`, `src-tauri/src/tests/components/clinical_records/ipc_tests.rs`: added and registered `clinical_list_measurement_views` and `clinical_get_measurement`.
  - `src/shared/api/clinical.ts`: added `listMeasurementViews` and `getMeasurement`, and aligned `LastVisitState` to Rust `LastVisit`.
  - `src/features/clinical/visit-helpers.ts`: added `MEASUREMENT_DEFINITIONS` (UCUM units and exact Rust bounds), `validateMeasurementDraft` (preserving `0` and partial blood pressure pairs), `filterMeasurementsByKindAndWindow`, and `buildMeasurementSeriesPlot` (SVG plot preserving absent-value gaps).
  - `src/features/clinical/{ClinicalMeasurementsSection.tsx, ClinicalMeasurementModals.tsx}`: implemented kind/period controls, online `getMeasurementSeries` toggle with explicit local vs online coverage, SVG evolution chart, paginated table with `— Sin valor registrado` footnote, source-record detail with linked encounter jump, create/correct modal, `Anular por error`, and online version history.
- **Verification**:
  - `cargo test --workspace --locked tests::components::clinical_records`: 67 passed, 0 failed.
  - `node --test tests/ui/clinical-product.test.mjs tests/ui/clinical-record.test.mjs tests/ui/clinical-visit.test.mjs tests/ui/*.test.mjs`: 133/133 passed.
  - `pnpm build`: passed (0 errors).
  - `git diff --check`: exit code 0.
