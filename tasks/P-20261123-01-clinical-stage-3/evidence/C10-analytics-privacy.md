# C10 checkpoint evidence — Analytics and transversal privacy (T31–T33, F16)

Date: 2026-11-23. Implemented sequentially after the user-approved C09 gate.
Online-only analytics; no SQLite persistence, no graphs/tables, no derived data.

## T31 — Measurement series (`clinical_records/analytics.rs`, `online.rs`, `inbound_online.rs`)

- `clinical_get_measurement_series` consumes `GET …/analytics/series` for all
  five kinds (`weight`, `temperature`, `oxygen_saturation`, `heart_rate`,
  `blood_pressure`) with `page ≥ 1`, `shows 1..=500`, exact enum query values
  (loopback-asserted), and `measurements` reauthorization on every call.
- Typed `SeriesResponseDto`/`SeriesPointDto` (`deny_unknown_fields`,
  `required_nullable` for `value`/`systolicValue`/`diastolicValue`): unknown
  fields, missing required keys, and negative `total` are rejected with
  `INVALID_RESPONSE`; zero stays `"0"`; BP components preserved with `value:
  null`; `points` and `total` stay independent; returned order is never
  re-sorted or re-completed (corrected-point replacement stays server-side).
- Offline/revoked/bad-input behavior: permission `none`, invalid UUID, and
  pagination violations fail locally with zero requests; nothing is fabricated.

## T32 — Growth (`clinical_get_growth`)

- `GET …/analytics/growth` for all four indicators (`weight_for_age`,
  `length_height_for_age`, `weight_for_length`, `bmi_for_age`).
- Typed `GrowthResponseDto`/`GrowthPointDto`: `zScore`, `limitExplanation`,
  and `referenceVersion` are required-nullable; decimal strings stay exact
  (zero preserved); missing references stay missing. No percentiles, bands,
  extrapolation, diagnosis, or WHO-coverage claims are derived locally.

## T33 — Integrated history, permission administration, privacy

- `clinical_history` (stage_two.rs) now iterates all twelve sections, emitting
  only the published references `declared_medication`, `care_plan`,
  `diagnostic_report`, `specialty_record` (plus Stage 1–2 types); dental
  findings/treatments, templates, care children, results, and attachments
  never appear (`history_reference` map unchanged from T08). Section filters
  apply before totals/pagination; `none` sections are filtered before totals;
  remote detail/history commands reauthorize their section on every call
  (existing `online.rs` behavior verified by route tests).
- Twelve-permission account administration: existing T04 suite
  (`components::account`, `components::identity`) re-run green as verification.
- Privacy: new tests assert integrated history never emits dental entries and
  that error surfaces carry stable codes with fixed messages — no patient
  IDs, names, notes, or payload bytes. Patient global search
  (`patients/adapters/outbound.rs`) contains no clinical table access;
  observability lines emit codes/correlation IDs only (log inspection during
  test runs).

## Verification

- `cargo test --workspace --locked`: **463 lib tests pass** (459 → +4 new:
  series, growth, integrated history, privacy error surfaces).
- `pnpm quality`: exit 0. `git diff --check`: clean.
- No generated artifacts or migrations touched; `required_nullable` visibility
  widened to `pub(crate)` (same crate) for the online-only DTOs; no new
  dependencies.

## Pending

- C10 user review gate.
- C11 activation + docs (T34–T36) next: flip `includeClinical=true`, full
  synthetic matrix, current-guide updates.
