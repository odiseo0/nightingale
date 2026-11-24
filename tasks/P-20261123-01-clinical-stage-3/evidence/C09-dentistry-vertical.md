# C09 checkpoint evidence — Dentistry vertical (T27–T30, F15)

Date: 2026-11-23. Implemented sequentially after the user-approved C08 gate.
Backend/IPC only; fictional `019a1234-…` data; no UI.

## What was delivered

- **T27 — Findings** (`src-tauri/src/components/clinical_records/dentistry.rs`):
  - `record_dental_finding` / `update_dental_finding` / `resolve_dental_finding`
    / `invalidate_dental_finding` with exact contract payloads (pinned in T02
    fixtures).
  - FDI validation in Rust: quadrants 1–4 permanent, 5–8 primary, teeth 1–8
    (`valid_tooth_fdi`, unit-tested for boundary values); surface enum typed
    from the contract (`DentalSurface`); partial `recordedDate`.
  - Duplicate active rejection: same patient/tooth/surface/kind across the
    merged accepted+provisional view → `DUPLICATE_ENTITY`; resolved and
    entered-in-error rows do not block; edits re-check without self-match.
  - Resolve (terminal for edits, empty payload, double-resolve = `NO_CHANGES`)
    stays distinct from entered-in-error (retraction with required reason).
- **T28 — Treatments**:
  - `add_dental_treatment` requires a finding of the same patient that is not
    entered-in-error (wrong-patient link → `VALIDATION_ERROR`); new treatments
    are `planned`.
  - `update_dental_treatment`: `performed` requires a valid performed date
    (`ClinicalDate`); planned never implies a date; treatment changes never
    resolve or edit the finding (asserted: finding version/status unchanged).
  - `invalidate_dental_treatment`: terminal retraction.
- **T29 — Six online routes** (`adapters/online.rs`), loopback-verified:
  findings list (`page/shows ≤ 500`, `toothFdi` with local FDI validation,
  `findingKind`, `findingStatus`, `recordStatus`), finding detail/history,
  treatments-by-finding list, treatment detail/history. Every call reauthorizes
  `specialtyTemplates`. Note: the plan text says "five" dental GET routes; the
  generated OpenAPI has six (finding detail added), and the generated JSON is
  authoritative — same discrepancy pattern recorded for reports in T03.
  No dental entry type is added to integrated clinical history.
- **T30 — IPC + TS**: 11 local commands (`adapters/inbound_dentistry.rs`) +
  6 remote commands (`inbound_online.rs`), registered in `lib.rs`, `build.rs`,
  `capabilities/default.json`, and typed clients in `src/shared/api/clinical.ts`.
  Remote findings list/detail commands extend the T03 map by the two extra
  routes the generated contract actually publishes.

## Verification

- `cargo test --workspace --locked`: **459 lib tests pass** (454 → +6 new
  dentistry tests: FDI boundaries, duplicate/resolve/invalidate lifecycle,
  treatment performed-date rules and side-effect freedom, permission gating,
  six-route loopback).
- `pnpm quality`: exit 0 (build + tsc + fmt + clippy `-D warnings` + tests).
- `git diff --check`: clean.
- No generated artifacts, migrations, or previous fixtures touched; no new
  dependencies; no clinical content in logs.

## Pending

- C09 user review gate.
- C10 analytics + transversal privacy (T31–T33) next.
