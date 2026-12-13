# T16 · Match the patient directory — Evidence

- **Date**: 2026-12-06
- **Implementation**:
  - `src/features/patients/directory-helpers.ts`: `patientResultLabel`, `pagerChoices`, `partitionPatientAppointments`, `formatPatientPhone`.
  - `src/features/patients/PatientsPage.tsx`: Open Design `Directorio` header, `.directory-tools` search + filter menu (`Todas`, `Con cita próxima`, `Por completar`, `Inactivos`), `.directory-table` with `Paciente`, `Contacto`, `Próxima cita`, `Última atendida`, row action menu (`Abrir ficha`, `Agendar cita` when complete & bookable), narrow `@container` responsive layout, Open Design empty states, and numbered pagination.
  - `src/App.css`: `.patient-directory` `@container` rules and directory table/pager styles.
- **Verification**:
  - `node --test tests/ui/*.test.mjs`: 125/125 passed (`tests/ui/patients-directory.test.mjs`).
  - `cargo test --workspace --locked tests::components::patients`: 61 passed, 0 failed, 1 ignored (`manual_p17_responsible_contact_flow_with_two_devices`).
  - `pnpm build`: passed (0 errors).
  - `git diff --check`: exit code 0.
