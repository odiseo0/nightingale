# T14 · Connect appointment lifecycle actions — Evidence

- **Date**: 2026-12-06
- **Implementation**:
  - `src/features/appointments/LifecycleActions.tsx`: Open Design `.appointment-detail-actions` with `Más acciones` menu (`Reprogramar`, conditional `Marcar como atendida`, conditional `Marcar como inasistencia` per `noShowGraceMinutes`, `Cancelar cita`), independent clinical CTA (`Ver atención clínica` / `Registrar atención`), primary administrative CTA (`Confirmar cita` / `Marcar como atendida`), single-intent `busyRef`, versioned `baseOf(row)` calls, and `Modal` destructive confirmations (`¿Cancelar esta cita?`, `¿Registrar inasistencia?`) autofocusing the safe button.
  - `src/features/appointments/RescheduleForm.tsx` & `ReschedulePage.tsx`: Open Design `Horario actual` + `Nuevo horario` with `Horas sugeridas` excluding the current slot on the same date, confirmation-reset note, and `useBlocker`.
  - `src/features/appointments/ConflictReviewModal.tsx` & `src/features/sync/SyncReviewPage.tsx`: Open Design `Revisar horario` comparison dialog (`Horario vigente` vs `Propuesta` + `Elegir otro horario`); `Conservar horario vigente` remains **Blocked** on T15 native sync-resolution command.
- **Verification**:
  - `node --test tests/ui/*.test.mjs`: 120/120 passed (includes `computeAppointmentActions` eligibility matrix).
  - `cargo test --workspace --locked tests::components::appointments`: 59 passed, 0 failed, 1 ignored.
  - `pnpm build`: passed (0 errors).
  - `git diff --check`: exit code 0.
