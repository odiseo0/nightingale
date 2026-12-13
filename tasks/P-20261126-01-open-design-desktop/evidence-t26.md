# T26 · Implement encounter medication instructions — Evidence

- **Date**: 2026-12-06
- **Implementation**:
  - `src/features/clinical/care-helpers.ts`: added `parseEncounterIndications`, `serializeEncounterIndications`, and `formatMedicationInstructionsSummary` for structured `[Indicaciones de medicación]` round-trip persistence inside `Encounter.indications`, preserving general indications and per-entry attribution (`author`, `recordedAt`).
  - `src/features/clinical/ClinicalEditorPage.tsx`: added `.clinical-draft-section` `Indicaciones de medicación` with `+ Añadir indicación`, `Editar`, `Quitar` modal, and `Indicaciones de medicación` diff in `Revisar corrección`.
  - `src/features/clinical/ClinicalVisitsSection.tsx`: rendered parsed general indications and `.medication-details` instruction rows with author/date attribution in encounter detail.
  - `src/features/clinical/ClinicalMedicationsSection.tsx`: added `Indicaciones del profesional` view scoped to `encounters` permission and `Vincular indicación a una atención` modal.
- **Verification**:
  - `node --test tests/ui/clinical-product.test.mjs tests/ui/clinical-record.test.mjs tests/ui/clinical-visit.test.mjs tests/ui/clinical-care.test.mjs tests/ui/*.test.mjs`: 137/137 passed.
  - `pnpm build`: passed (0 errors).
  - `git diff --check`: exit code 0.
