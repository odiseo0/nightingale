# T07: Complete IPC content and acceptance matrices

Date: 2026-11-24. Status: complete. Depends on T06 (done). No production code changed; this task adds proof.

## New content fixtures (`content_tests.rs`, 4 tests)

- **Every enum literal round-trips through IPC** — all 53 literals of the 11 contract enums (10 link statuses, 5 resolutions, 2 review states, 3 severities, 3 indication types, 6 frequencies, 3 adverse types, 4 interaction types, 7 population statuses, 3 trimesters, 4 extraction methods) deserialize into their typed enum and serialize back to the identical literal. Unknown literals (`approved`, `safe`) fail instead of defaulting.
- **Every product field** — a rich fixture (very long name, non-null manufacturer, two monograph/canonical IDs, `historical_partial` + `historical_product_match`, foreign-reference with two sources and a URL containing `?`/`#`) is asserted field-by-field (all 13 fields plus every reference subfield) and round-trips exactly.
- **Every monograph section and nested field** — a rich 19-section document asserts, individually: identity/aliases, ATC, therapeutic group with 2 associations, >300-char overview, mechanism, 3 indications covering every type, 3 alerts covering every severity, 2 posologies with every nullable in both states, forms, reference specialties, all 6 special populations with distinct statuses and all 3 trimesters, safety with all 3 interaction types and a full adverse effect (`action`, `critical: true`), all 4 pharmacological sections, 2 sources with exact consulted/revised/updated dates and URLs (compared as data — nothing opens them), 2 provenance entries with different extraction methods and null/non-null sections, and a `reviewed` review with date and reviewer. Round-trips exactly.
- **Empty arrays and catalog context** — a document with every list empty and a >200-char medical notice round-trips exactly; the 64-hex fingerprint and cutoff date are preserved.

## Acceptance matrices

### V01 — routes, models, staff access, search/filter/order/pagination

| Aspect | Evidence |
|---|---|
| Exactly four GET routes, exact parameters and codes | `contract_tests::vademecum_exposes_exactly_four_get_routes_with_contract_parameters` |
| 200 envelopes reference the right models | `contract_tests::vademecum_responses_reference_the_expected_envelopes` |
| 29 closed models reachable from the envelopes | `contract_tests::vademecum_models_are_closed_complete_and_reachable` |
| Owner and assistant share access; no clinical permission consulted | `authorization_tests::owner_and_assistant_with_active_access_read_and_persist_the_fresh_access` |
| `q`, `monographId`, `page`, `shows` reach the wire exactly; Unicode encoded | `online_tests::product_list_sends_filters_and_preserves_server_order` |
| Server order preserved (no local re-ranking) | same test (REG-2/B before REG-1) |
| Page bounds and slug validation before HTTP | `online_tests::invalid_inputs_fail_locally_without_any_http_call`, `ipc_tests::requests_are_camel_case_closed_and_defaulted` |

### V03 — explicit error states

| Case | Stable code | Evidence |
|---|---|---|
| 401 / 403 / 404 / 422 / 503 | `AUTHENTICATION_REQUIRED` / `PERMISSION_DENIED` / `NOT_FOUND` / `VALIDATION_ERROR` / `SERVICE_UNAVAILABLE` | `online_tests::http_outcomes_map_to_distinct_stable_codes` |
| Unavailable release (503) is never an empty page | error path only; empty `items` requires a 200 | `authorization_tests::refresh_unavailable_returns_a_stable_error_and_disables_nothing`, fixtures separate empty-page 200 from 503 |
| Offline / connection refused | `TEMPORARY_FAILURE`, no stale content, address not leaked | same test |
| Malformed responses (unknown enum, missing required field, unknown field) | `INVALID_RESPONSE` | `online_tests::unknown_enums_missing_fields_and_unknown_fields_are_invalid_responses`, `hardening_tests::successful_reads_leave_no_rows...` |
| Revocation and account change block later reads | `PERMISSION_DENIED` without HTTP | `hardening_tests::denial_or_logout_blocks_subsequent_reads_without_http`, `authorization_tests::account_switch_during_the_read_is_rejected...` |

### V04 — no persistence or clinical side effects

| Property | Evidence |
|---|---|
| No table/migration/Outbox/snapshot/delta/SSE/projection mentions vademecum | static scan in [evidence-t06.md](evidence-t06.md) |
| Full-database marker scan after reads finds no catalog content; sync tables and patient/clinical/appointment views stay empty | `hardening_tests` (all three tests) |
| No clinical write path exists (read-only models/commands; no patient input in any DTO) | `ipc_tests` request shapes; static review |
| TypeScript client holds no cache/storage/fetch | static scan in evidence-t06 |

### V02 — explicitly DTO-only

V02 evidence in this plan is **limited to lossless DTO preservation**: catalog context, medical notice, cutoff, sources, provenance, review state, link/resolution quality and foreign-reference scope all survive IPC unaltered and un-upgraded (content tests above plus the round-trip tests in `ipc_tests.rs`). **No visual presentation, screen, accessibility or source-opening acceptance is claimed**; those belong to the later presentation plan.

## Verification results

| Check | Result |
|---|---|
| `cargo test --workspace --locked vademecum` | 30 pass |
| `cargo test --workspace --locked` | 495 passed, 0 failed, 9 ignored |
| `pnpm quality` | Passes |
| `git diff --check` | Clean |

## Skills applied

- `$minimal-code`: fixtures only; reused the existing enum/model types and test module structure. No production change.
- `$docs-first-framework-code`: not applicable (no framework pattern).
