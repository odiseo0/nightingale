# T27 · Implement care plans — Evidence

- **Date**: 2026-12-06
- **Implementation**:
  - `src/shared/api/clinical.ts`: added `CarePlanState`, `CarePlanGoalState`, `CarePlanActionState`, `CarePlanReviewState`, and their Stage 3 enums.
  - `src/features/clinical/care-helpers.ts`: added `CARE_PLAN_STATUS_LABELS`, `CARE_GOAL_KIND_LABELS`, `CARE_GOAL_EVALUATION_LABELS`, `isCarePlanClosed`, `partitionCarePlans`, `partitionCareActions`, and `sortCareReviews`.
  - `src/features/clinical/{ClinicalCarePlansSection.tsx, ClinicalCarePlanModals.tsx}`: implemented `Planes abiertos` / `Planes cerrados o cancelados` lists, plan detail with goals (`Narrativo`/`Medible`), evaluations (`evaluateCarePlanGoal`), pending/completed actions (`completeCarePlanAction`), reviews (`addCarePlanReview`), status transitions (`Activo`/`Suspendido`/`Cerrado`/`Cancelado`), safe `Anular por error` for plan/goal/action/review, and online `Historial de versiones`.
  - `src/features/clinical/{ClinicalRecordPage.tsx, ClinicalOverviewPanel.tsx}`: wired `ClinicalCarePlansSection` and `Seguimiento` (`.care-overview`) card on `Resumen clínico`.
- **Verification**:
  - `node --test tests/ui/clinical-product.test.mjs tests/ui/clinical-record.test.mjs tests/ui/clinical-visit.test.mjs tests/ui/clinical-care.test.mjs tests/ui/*.test.mjs`: 137/137 passed.
  - `pnpm build`: passed (0 errors).
  - `git diff --check`: exit code 0.
