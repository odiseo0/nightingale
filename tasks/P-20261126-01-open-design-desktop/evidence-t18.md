# T18 · Build the administrative summary — Evidence

- **Date**: 2026-12-06
- **Implementation**:
  - `src/features/patients/PatientRecordPage.tsx`: Open Design `.profile-header` (avatar, name, `Ficha por completar`/`Inactivo` badges, `Directorio`, `Editar datos`, `+ Nueva cita`), `.record-tabs` (`Resumen` + permission-gated `Registro clínico` via `getClinicalAccess()`), and `.profile-grid` (`Próxima cita` with `Ver en agenda`, `Datos y contacto` with active responsibles, paginated `Historial de citas` with `Ver en agenda`).
  - `src/features/patients/directory-helpers.ts`: `buildAgendaReturnState` restoring exact date (`civil`) and `selectedId` in `sessionStorage("agenda:estado")`.
- **Verification**:
  - `node --test tests/ui/*.test.mjs`: 125/125 passed (`tests/ui/patients-directory.test.mjs`).
  - `cargo test --workspace --locked tests::components::patients`: 61 passed, 0 failed, 1 ignored.
  - `pnpm build`: passed (0 errors).
  - `git diff --check`: exit code 0.
