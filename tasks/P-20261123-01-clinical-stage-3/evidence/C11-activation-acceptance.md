# C11 checkpoint evidence — Activation and backend acceptance (T34–T36)

Date: 2026-11-23. Implemented after the user-approved C10 gate.

## T34 — Full synthetic matrix and `includeClinical=true` activation

- **Activation flip** (`sync/snapshot.rs`): production `rebuild()` now requests
  `SnapshotRequest { include_clinical: true }`; the test-only
  `rebuild_clinical` helper was removed and all Tauri tests use `rebuild()`.
- **Request-capture proof** (`snapshot_tests.rs`): the test renamed to
  `production_scope_requests_clinical_and_twelve_sections_with_template_keys_install`
  asserts the POST body is exactly `{"includeClinical": true}` and that a
  twelve-section scope with a composite-key `specialty_template` item installs
  end to end.
- **Recovery invariants preserved**: the coordinator test
  `expired_cursor_after_pending_release_starts_one_fresh_capture_in_same_cycle`
  seeds its pending window with `includeClinical=true` (matching the new
  production scope); scope-mismatch, epoch change, and legacy metadata still
  return `RecoveryRequired`, and Outbox/receipts/conflicts/intentions are
  preserved (existing suites re-run green).
- **Complete synthetic matrix**: contract fixtures (`contract_tests.rs`) cover
  all 104 actions (42 administrative + 24 clinical/permission + 38 Stage 3)
  and all 37 projections, including changed response fields and unknown-field
  rejection; sync matrices (replay, remove, reset, rollback, restart,
  reconciliation, linked groups) re-run green after the flip.

## T35 — Command-level Stage 3 acceptance (evidence mapping, no new code)

Command/state checklist mapped to executed suites (all with fictional data,
command-level, no UI claims):

| Workflow block | Commands covered | Suites |
|---|---|---|
| Declared medication (4 actions, 3 online routes, 8 IPC) | declare/update/review/invalidate, list/detail/history, filters, terminal EIE | `medication_tests.rs`, contract fixtures |
| Care plans/goals/actions/reviews (13 actions, 12 routes, 31 IPC) | create/edit/suspend/close, independent evaluation, side-effect-free completion/review, cross-plan rejection | `care_tests.rs` (6 scenarios) |
| Reports/results/correction/attachments (11 actions, 7 routes, 17 IPC) | atomic correction, typed zero/null values, hash/size upload boundary, bounded verified download | `reports_tests.rs`, `reports_support.rs`, T03 probes |
| Specialty templates/records (6 actions, 6 routes, 16 IPC) | versioned templates, retire history, typed values, immutable applied version, assistant mutation | `specialty_tests.rs` (5 scenarios) |
| Dentistry (7 actions, 6 routes, 17 IPC) | FDI boundaries, duplicate active, resolve vs EIE, performed-date rules | `dentistry_tests.rs` (6 scenarios) |
| Series/growth (2 online commands) | 5 kinds, 4 indicators, points/total independence, corrected points, optional references, malformed rejection | `analytics_tests.rs` |
| Integrated history + privacy (existing IPC) | published references only, section filters before totals, revoked sections, error surfaces without content | `history_privacy_tests.rs` |
| Permissions administration (existing IPC) | twelve levels, owner-scoped online payload, legacy null scope, epoch changes | `components::account`, `components::identity` suites |

States exercised across suites: first read, refresh, empty, no matches,
missing coverage, stale/offline (`RecoveryRequired`, local reads available),
error (stable codes), saved (provisional + Outbox), conflict
(`VERSION_CONFLICT`), rejection (dependency failure), permission loss
(`PERMISSION_DENIED` before data/totals/content). Attachment
upload/download bytes verified against SHA-256/size metadata.

## T36 — Current guides updated

- `docs/technical/components/clinical-records.md`: rewritten to describe the
  delivered Stage 3 backend (12 sections, migration 0013, composite template
  keys, vertical-specific rules, `includeClinical=true`, complete IPC families,
  verification commands, pending real matrix). No visual claims; presentation
  explicitly deferred.
- `docs/operations/development.md`: introduction and contract-cut paragraphs
  updated to the consumed Stage 3 state.
- Historical plans and generated contract artifacts untouched.

## Verification on this deliverable

- `cargo test --workspace --locked`: 463 lib tests + integration suites green.
- `pnpm quality`: exit 0. `git diff --check`: clean.

## Pending

- C11 user review gate; then C12 real-environment matrix (T37–T39), which
  requires `NIGHTINGALE_API_BASE_URL` + OIDC and otherwise stays open with
  exact missing cases recorded.
