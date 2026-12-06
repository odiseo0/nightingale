# T23 · Connect antecedents and vaccines — Evidence

- **Date**: 2026-12-06
- **Implementation**:
  - `src/shared/api/clinical.ts`: added `AntecedentState`, `ImmunizationState`, and `EncounterLinkInput`.
  - `src/features/clinical/{ClinicalBackgroundSection.tsx, ClinicalBackgroundModals.tsx}`: implemented `antecedents` (`Personal`, `Familiar` with required `relatedPersonDescription`, `Otro`, partial dates, optional encounter link) and `immunizations` (`Declarada`, `Administrada aquí` requiring encounter link, `Desconocido`, collapsible `Datos del producto`), list/detail views, `Anular por error`, and online version history.
  - `src/features/clinical/ClinicalRecordPage.tsx`: wired `ClinicalBackgroundSection` for `antecedents` and `immunizations`.
- **Verification**:
  - `cargo test --workspace --locked tests::components::clinical_records`: 67 passed, 0 failed.
  - `node --test tests/ui/clinical-product.test.mjs tests/ui/clinical-record.test.mjs tests/ui/clinical-visit.test.mjs tests/ui/*.test.mjs`: 133/133 passed.
  - `pnpm build`: passed (0 errors).
  - `git diff --check`: exit code 0.
