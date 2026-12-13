# T17 · Complete patient registration and editing — Evidence

- **Date**: 2026-12-06
- **Implementation**:
  - `src/features/patients/PatientEditorPage.tsx`: unified `own_document` and `minor_without_document` registration/editing, shared contact search/creation, idempotency guards (`createdPatientId`, `createdContactId`, `relationshipCreated`), `useBlocker`, booking draft return (`Volver a la cita`, `Registrar y seleccionar`), and 4px `rem` typography cleanup.
- **Verification**:
  - `cargo test --workspace --locked tests::components::patients`: 61 passed, 0 failed, 1 ignored.
  - `node --test tests/ui/*.test.mjs`: 125/125 passed.
  - `pnpm build`: passed (0 errors).
  - `git diff --check`: exit code 0.
