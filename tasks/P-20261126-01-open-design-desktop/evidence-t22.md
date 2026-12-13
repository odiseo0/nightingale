# T22 · Implement encounters and notes — Evidence

- **Date**: 2026-12-06
- **Implementation**:
  - `src/features/clinical/visit-helpers.ts`: implemented `encounterLinkFromRow`, `eligibleAppointmentsForEncounter`, `buildCorrectionDiff`, and RFC 3339 <-> `datetime-local` helpers.
  - `src/features/appointments/{appointment-helpers.ts, AppointmentDetail.tsx}`: extended `EncounterPreparation` with `linkedEncounterId` and routed `Ver atención clínica` directly to `?seccion=encounters&registro=<id>`.
  - `src/features/clinical/ClinicalVisitsSection.tsx`: implemented `encounters` and `notes` list/detail views, linked appointments and child records (`Registros vinculados`), safe `Anular por error` confirmation modal, and on-demand online `Historial de versiones`.
  - `src/features/clinical/ClinicalEditorPage.tsx` & `src/App.css`: implemented two-column Open Design editor (`.clinical-layout.clinical-editor-layout`) with `.clinical-context` sidebar, `attendingProfessionalId` & `appointmentId` selectors, inline `Mediciones de la atención` draft list, `Revisar corrección` diff modal, `useBlocker` + `beforeunload` unsaved-changes guard, and `encounterLinkFromRow` note linking.
- **Verification**:
  - `cargo test --workspace --locked tests::components::clinical_records`: 67 passed, 0 failed.
  - `node --test tests/ui/clinical-product.test.mjs tests/ui/clinical-record.test.mjs tests/ui/clinical-visit.test.mjs tests/ui/*.test.mjs`: 133/133 passed.
  - `pnpm build`: passed (0 errors).
  - `git diff --check`: exit code 0.
