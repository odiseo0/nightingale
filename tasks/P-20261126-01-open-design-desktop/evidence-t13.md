# T13 · Match appointment detail — Evidence

- **Date**: 2026-12-06
- **Implementation**:
  - `src/features/appointments/appointment-helpers.ts`: `extractActiveAllergies`, `extractEncounterPreparation`, `computeAppointmentActions`.
  - `src/features/appointments/AppointmentDetail.tsx`: Open Design `.appointment-detail-person` (avatar, clickable patient link to `/paciente/:patientId`, birth date or masked document `…1234`, status badge), `.appointment-detail-time`, conflict notice (`needsReviewOf(row)` only, silent normal sync), independent per-section clinical preparation (`getClinicalAccess()` checking `allergies` and `encounters` separately), logistics (`Lugar` ending in city & state, `Teléfono` direct or active responsible), and collapsible accepted history.
  - `src/features/appointments/AgendaPage.tsx` & `AppointmentPage.tsx`: opens `Detalle de la cita` in canonical `Modal` from Day/Week/Month and preserves `/cita/:appointmentId`.
- **Verification**:
  - `node --test tests/ui/*.test.mjs`: 120/120 passed (includes `extractActiveAllergies`, `extractEncounterPreparation`, and silent-sync/no-pure-white guards).
  - `cargo test --workspace --locked tests::components::appointments`: 59 passed, 0 failed, 1 ignored.
  - `pnpm build`: passed (0 errors).
  - `git diff --check`: exit code 0.
