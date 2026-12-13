# T25 · Implement declared medication — Evidence

- **Date**: 2026-12-06
- **Implementation**:
  - `src/shared/api/clinical.ts`: added `MedicationSourceType`, `MedicationReviewStatus`, and `DeclaredMedicationState`.
  - `src/features/clinical/care-helpers.ts`: added `MEDICATION_SOURCE_LABELS`, `MEDICATION_REVIEW_LABELS`, `validateMedicationDates`, and `partitionDeclaredMedications`.
  - `src/features/clinical/{ClinicalMedicationsSection.tsx, ClinicalMedicationModals.tsx}`: implemented `Pendiente de revisión` / `Revisada` lists, full detail with optional `Datos informados` and `Ver atención vinculada`, `Registrar` / `Editar medicamento declarado` modal, `Confirmar revisión` modal (`reviewDeclaredMedication`), `Anular por error` modal (`invalidateDeclaredMedication`), and on-demand online `Historial de versiones`.
  - `src/features/clinical/ClinicalRecordPage.tsx`: wired `ClinicalMedicationsSection` for `declaredMedications`.
- **Verification**:
  - `node --test tests/ui/clinical-product.test.mjs tests/ui/clinical-record.test.mjs tests/ui/clinical-visit.test.mjs tests/ui/clinical-care.test.mjs tests/ui/*.test.mjs`: 137/137 passed.
  - `pnpm build`: passed (0 errors).
  - `git diff --check`: exit code 0.
