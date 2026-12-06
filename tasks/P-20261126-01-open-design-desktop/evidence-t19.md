# T19 · Implement the clinical record shell — Evidence

- **Date**: 2026-12-06
- **Implementation**:
  - `src-tauri/src/components/clinical_records/adapters/inbound.rs`, `src-tauri/src/lib.rs`, `src-tauri/build.rs`, `src-tauri/capabilities/default.json`, `src-tauri/src/tests/components/clinical_records/ipc_tests.rs`: added and registered `clinical_get_profile_view` and `clinical_get_section_review` read-only IPC commands.
  - `src/features/clinical/record-helpers.ts`: implemented grouped Open Design section navigation (`CHART_SECTION_GROUPS`), independent per-section permission helpers (`hasAnyClinicalRead`, `canReadChartSection`, `canWriteChartSection`, `visibleChartSectionGroups`, `resolveRequestedSection`), and patient identity helpers.
  - `src/features/clinical/ClinicalRecordPage.tsx` & `src/App.css`: implemented sticky `.clinical-patient-bar`, `.record-tabs` (`Resumen` / `Registro clínico`), desktop grouped `.chart-section-rail` and narrow `<select>` with `<optgroup>`, URL `seccion`/`registro` persistence, full patient-state reset on `patientId` change, and explicit deep-link access-denied handling.
- **Verification**:
  - `cargo test --workspace --locked tests::components::clinical_records`: 67 passed, 0 failed.
  - `node --test tests/ui/clinical-product.test.mjs tests/ui/clinical-record.test.mjs tests/ui/*.test.mjs`: 129/129 passed.
  - `pnpm build`: passed (0 errors).
  - `git diff --check`: exit code 0.
