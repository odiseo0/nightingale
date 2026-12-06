# T20 · Build clinical overview and history — Evidence

- **Date**: 2026-12-06
- **Implementation**:
  - `src/features/clinical/ClinicalOverviewPanel.tsx`: built Open Design `Resumen clínico` showing `Perfil clínico` summary, `.chart-safety-row` (`Condiciones activas` + `.clinical-allergy-strip`), `Última atención`, and `Mediciones recientes` strictly gated by per-section read permissions.
  - `src/features/clinical/ClinicalHistoryPanel.tsx`: connected `getClinicalHistory` (local coverage `"Estado actual local, no una historia completa."`) and on-demand `getRemoteClinicalHistory` (`"Historial remoto completo consultado en línea."`), search/type/date-range filters (`from <= to`), pagination (6 per page), split detail view, and `Volver al historial` context return.
- **Verification**:
  - `cargo test --workspace --locked tests::components::clinical_records`: 67 passed, 0 failed.
  - `node --test tests/ui/clinical-product.test.mjs tests/ui/clinical-record.test.mjs tests/ui/*.test.mjs`: 129/129 passed.
  - `pnpm build`: passed (0 errors).
  - `git diff --check`: exit code 0.
