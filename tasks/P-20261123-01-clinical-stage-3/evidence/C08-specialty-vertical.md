# C08 checkpoint evidence — Specialty vertical (T23–T26, F14)

Date: 2026-11-23. Implemented sequentially after the user-approved C07 gate.
No UX/UI work; deliverable is the Rust/SQLite/sync vertical, typed IPC/DTOs,
TypeScript clients, and command-level verification with fictional data only.

## What was delivered

- **T23 — Account-scoped templates** (`src-tauri/src/components/clinical_records/specialty.rs`):
  - `create_specialty_template`: `dentistry`-only specialty, non-empty name, ≥1
    typed ordered field (`text`/`number`/`boolean`/`date_partial`) with unique
    keys and unique `displayOrder ≥ 1`, optional non-empty `options`; version 1,
    `active`; `patient_id: None` (account-scoped, no sentinel).
  - `update_specialty_template`: patchable `name`/`changeNote`/`fields` only;
    publishes the next version on the same template ID via the shared engine
    base resolution (`read_template` composite chaining); retired templates
    reject edits (`INVALID_STATE_TRANSITION`).
  - `retire_specialty_template`: empty contract payload; terminal; double-retire
    is `NO_CHANGES`; history/versions never deleted locally.
  - Assistants with `specialtyTemplates:read_write` mutate templates (test
    proves an `Assistant` role creates a template); `none`/`read` gates tested.
- **T24 — Versioned records** (same module):
  - `capture_specialty_record` requires an **accepted active** template
    (provisional-only → `NOT_FOUND`; retired → `INVALID_STATE_TRANSITION`);
    applied `templateVersion` = accepted version; payload never carries
    `templateVersion` (asserted against `clinical_local.payload`).
  - `validate_values`: known keys, no duplicates, exactly one typed slot per
    field kind, required fields present; `0`, `false`, and partial dates
    (`2026-11`) preserved (asserted in tests).
  - `update_specialty_record`: `recordedAt`/`values`/`correctionReason` patch;
    applied `templateVersion` immutable — values re-validate against the
    accepted fields of exactly that version (`accepted_template` composite
    read), never the newest one (test captures at v3 while v… stays pinned).
  - `invalidate_specialty_record`: terminal entered-in-error with required
    non-empty reason.
  - Local reads: `list_specialty_templates` (accepted retired versions +
    provisional chain, `outbound::intent_ids` added because the template view
    keys by `template_id`), `specialty_template_view`, `list_specialty_records`
    (optional `templateId` filter), `specialty_record_view` (own view, never
    the template view).
- **T25 — Six online routes** (`adapters/online.rs`), all loopback-verified in
  `specialty_online_routes_cover_all_six_contract_paths`:
  - Account-scoped: `GET …/specialty-templates` (`page/shows ≤ 500`,
    `templateStatus` filter), `…/specialty-templates/{id}`,
    `…/specialty-templates/{id}/history`.
  - Patient-scoped: `GET …/patients/{p}/specialty-records` (`page/shows`,
    `templateId` filter), `…/specialty-records/{id}`,
    `…/specialty-records/{id}/history`.
  - Pagination bounds, invalid UUIDs, and `none`-permission denial are rejected
    locally before any request.
- **T26 — IPC + TS** (`adapters/inbound_specialty.rs`, 10 local commands;
  `adapters/inbound_online.rs`, 6 remote commands; registered in `lib.rs`
  `generate_handler`, `build.rs` ACL list, `capabilities/default.json`
  `allow-…` entries; typed clients in `src/shared/api/clinical.ts`).
  Command names follow the frozen T03 IPC command map exactly.

## Verification

- `cargo test --workspace --locked`: **454 lib tests pass** (449 → +5 new
  specialty tests: templates lifecycle, field-shape validation, record value
  validation/immutability, terminal/permission gating, six-route loopback),
  plus doc-tests and integration suites.
- `pnpm quality`: exit 0 (build + tsc + `cargo fmt --check` + clippy
  `-D warnings` + all tests).
- `git diff --check`: clean (only pre-existing LF/CRLF notices).
- No generated contract artifacts, migrations, or previous fixtures touched;
  no new dependencies; no SQL outside adapters; no clinical content in logs.

## Notes / decisions

- The local **draft** may track `templateVersion` (it mirrors the accepted
  projection and the plan states the draft tracks the selected accepted
  version); only the **payload** sent to the API omits it — asserted in tests.
- History routes are consumed without pagination parameters, matching the
  existing care/medication history convention in `online.rs` (contract defaults
  apply server-side).
- Template detail/history IPC accepts `templateId` (or `entityId`) in the
  remote request; template list uses `templateStatus`.

## Pending

- C08 user review gate (this checkpoint).
- C09 dentistry (T27–T30) next.
