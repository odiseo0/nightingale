# T10 · Build the booking dialog — Evidence

- **Date**: 2026-12-06
- **Implementation**:
  - `src/features/appointments/booking-helpers.ts`: `suggestedStartClocks`, `resolveSlotForClock` (DST-safe UTC anchoring inside Rust `AvailabilityEvaluation.intervals`), `pickInitialOffer`, `computeEndClock`, `patientIdentityLine`.
  - `src/features/appointments/BookingFields.tsx`: Open Design `Datos de la cita` + `Horario` fieldsets, searchable patient picker (`listPatients`), service select, minor responsible contact selector, `Fecha`, `Horas sugeridas` (`role="group"` + `aria-pressed`), `Desde`/`Hasta`, and inline conflict hints.
  - `src/features/appointments/BookingForm.tsx` & `src/features/appointments/AppointmentEditorPage.tsx`: reusable form supporting Agenda modal (`+ Nueva cita`, free slots) and `/cita/nueva` (`?paciente=`, `?fecha=`, `?desde=`, `?hasta=`), single-intent `savingRef`, dirty close/navigation guards.
  - `src/features/appointments/AgendaPage.tsx`: opens `Nueva cita` in canonical `Modal` and refreshes Day/Week/Month on save.
- **Verification**:
  - `node --test tests/ui/*.test.mjs`: 120/120 passed (`tests/ui/booking-and-detail.test.mjs`).
  - `cargo test --workspace --locked tests::components::appointments`: 59 passed, 0 failed, 1 ignored (`manual_t25_appointments_with_real_api`).
  - `pnpm build`: passed (0 errors).
  - `git diff --check`: exit code 0.
- **Note on T12**: Optional booking reason (`Motivo de la cita`) remains **Blocked** on the official API booking-reason export and native migration (`c01-contract-differences.md`).
