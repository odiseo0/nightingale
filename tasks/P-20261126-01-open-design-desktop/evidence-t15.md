# T15 · Surface sync conflicts clearly — Evidence

- **Date**: 2026-12-06
- **Implementation**:
  - `src-tauri/src/components/appointments/application.rs`: added `DiscardConflictResult { appointment_id, discarded_operation_ids, restored_accepted_version }`.
  - `src-tauri/src/components/appointments/adapters/outbound.rs`: added `discard_conflict`, `resolve_conflict_reschedule`, `conflicted_local_operations` (refuses healthy `pending`/`in_flight`/`unknown`/`retryable`/`accepted` operations and checks cross-entity `sync_outbox` `depends_on`), and `delete_local_operations` (atomically removes from `appointment_local` and `sync_outbox`).
  - `src-tauri/src/components/appointments/adapters/inbound_commands.rs`, `src-tauri/src/lib.rs`, `src-tauri/build.rs`, `src-tauri/capabilities/default.json`: registered `appointments_discard_conflict` and `appointments_resolve_conflict_reschedule` IPC commands and permissions.
  - `src/shared/api/appointments.ts`, `src/features/appointments/{ConflictReviewModal.tsx, RescheduleForm.tsx, AppointmentDetail.tsx}`, `src/features/sync/SyncReviewPage.tsx`: wired `Conservar horario vigente` to `discardAppointmentConflict` (with `busyRef`, error alert, and `onKeptAccepted`) and anchored `Elegir otro horario` conflict reschedule to `row.accepted.state` via `resolveAppointmentConflictReschedule`.
- **Verification**:
  - `cargo test --workspace --locked tests::components::appointments::ipc_registration_tests`: 1 passed, 0 failed.
  - `cargo test --workspace --locked tests::components::appointments`: 62 passed, 0 failed, 1 ignored (includes `discard_conflict_restores_accepted_schedule_and_rejects_healthy_pending` and `resolve_conflict_reschedule_replaces_conflict_atomically_and_rolls_back_on_unavailable`).
  - `pnpm build`: passed (0 errors).
  - `git diff --check`: exit code 0.
