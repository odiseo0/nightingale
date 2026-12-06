# T12 · Implement appointment booking — Evidence

- **Date**: 2026-12-06
- **Implementation**:
  - `nightingale-api`:
    - `migrations/versions/20261206_01_appointment_booking_reason.py` & `docs/database-schema.md`: added nullable `appointments.booking_reason` (`ck_appointments_booking_reason_nonblank`, 1–240 non-blank chars).
    - `src/api/appointments/{repository/models.py, domain/appointments.py, application/appointments_cases.py, application/snapshot_cases.py}`: added optional `booking_reason` on `CreateAppointmentPayload` (owner-only), `AppointmentBookingReasonResponse`, and `clinical_encounters`-scoped snapshot/change emission (`AppointmentResponse` and `AppointmentHistoryResponse` remain free of `booking_reason`).
    - `src/api/accounts/domain/policies.py` & `src/api/sync/{domain/operations.py, domain/downloads.py, application/download_cases.py}`: wired `appointment_booking_reason` audience (`clinical_encounters`) and scoped `remove` emission.
    - Regenerated `nightingale-api/contracts/api-v1/` via `scripts/export_contracts.py` (`157 paths, 296 HTTP schemas, 112 batch actions`).
  - `nightingale`:
    - `src-tauri/migrations/0014_appointment_booking_reason.sql` & `src-tauri/src/platform/sqlite/mod.rs`: added `appointment_booking_reason_view` (schema v14).
    - `src-tauri/src/components/sync/{remote.rs, adapters/remote_models.rs}` & `src-tauri/src/components/appointments/adapters/projector.rs`: projected `EntityType::AppointmentBookingReason` upserts and removes.
    - `src-tauri/src/components/appointments/{domain.rs, application.rs, adapters/inbound_commands.rs, adapters/intents.rs, adapters/outbound.rs, adapters/inbound_queries.rs}`: added `BookingReason` VO, owner-only creation guard, left-join read of `appointment_booking_reason_view`, `list_appointments` stripping, and `get_appointment` gating (`Owner` or `ClinicalSection::Encounters != None`).
    - `src/shared/api/appointments.ts`, `src/features/appointments/{booking-helpers.ts, BookingFields.tsx, BookingForm.tsx, AppointmentDetail.tsx}`, `src/App.css`: wired owner-only optional `Motivo de la cita` textarea (max 240 chars), `BookingDraft` preservation, and `Sin motivo registrado` fallback in detail.
- **Verification**:
  - `nightingale-api`: `.\.venv\Scripts\python.exe -m unittest tests.test_appointments tests.test_project_structure` (9 tests, OK); `.\.venv\Scripts\python.exe -m scripts.export_contracts --check` (passed).
  - `nightingale`: `cargo test --workspace --locked tests::components::appointments` (62 passed, 0 failed, 1 ignored); `cargo test --workspace --locked tests::components::sync` (75 passed, 0 failed, 3 ignored); `cargo test --workspace --locked platform::sqlite` (23 passed, 0 failed); `node --test tests/ui/*.test.mjs` (125/125 passed); `pnpm build` (passed, 0 errors); `git diff --check` (exit 0).
- **Pending limits**:
  - Alembic migration `20261206_01_appointment_booking_reason.py` not yet executed against a live PostgreSQL instance in this workspace.
  - `nightingale/docs/contracts/api-v1/` remains pinned to its 2026-11-22 cut until an explicit contract import is scheduled.
