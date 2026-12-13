# T21 · Connect profile, conditions, and allergies — Evidence

- **Date**: 2026-12-06
- **Implementation**:
  - `src/shared/api/clinical.ts`: added typed clinical DTOs, `getClinicalProfileView`, and `getSectionReview`.
  - `src/features/clinical/ClinicalProfileSection.tsx`: connected `getClinicalProfile`, `setSexAtBirth` modal with `baseOfClinical(profileView)`, and collapsible online `getRemoteProfileHistory`.
  - `src/features/clinical/ClinicalRiskSection.tsx` & `src/features/clinical/ClinicalRiskModals.tsx`: connected `conditions` and `allergies` lists, detail views, explicit `setSectionReview` controls (`Ninguna conocida`, `No preguntado`, `Desconocida`), create/edit modals (`kind` on `createAllergy`, `type` patch on `updateAllergy`), safe-focused `Anular por error` confirmation modal, and on-demand remote record history.
  - `src/features/clinical/ClinicalEditorPage.tsx`: fixed `createAllergy` (`kind`) and `setSectionReview` (`status`) DTO field names.
- **Verification**:
  - `cargo test --workspace --locked tests::components::clinical_records`: 67 passed, 0 failed.
  - `node --test tests/ui/clinical-product.test.mjs tests/ui/clinical-record.test.mjs tests/ui/*.test.mjs`: 129/129 passed.
  - `pnpm build`: passed (0 errors).
  - `git diff --check`: exit code 0.
