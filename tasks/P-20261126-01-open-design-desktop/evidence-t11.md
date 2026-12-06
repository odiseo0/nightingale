# T11 · Return from registration to the booking draft — Evidence

- **Date**: 2026-12-06
- **Implementation**:
  - `src/features/appointments/BookingForm.tsx`: saves `BookingDraft` (`offerKey`, `civil`, `startClock`, `responsibleId`) to `sessionStorage("cita:borrador")` before navigating to `/pacientes/nueva?desde=cita` and restores it cleanly when returning.
  - `src/features/patients/PatientEditorPage.tsx`: uses `useSearchParams()` for `?desde=cita`, renders `Volver a la cita` in header and `Registrar y seleccionar` as the primary submit CTA, preserves `createdPatientId`/`createdContactId`/`relationshipCreated` idempotency guards, and returns to `/cita/nueva?paciente=:id` with feedback.
- **Verification**:
  - `node --test tests/ui/*.test.mjs`: 120/120 passed.
  - `cargo test --workspace --locked tests::components::patients`: 61 passed, 0 failed, 1 ignored (`manual_p17_responsible_contact_flow_with_two_devices`).
  - `pnpm build`: passed (0 errors).
  - `git diff --check`: exit code 0.
