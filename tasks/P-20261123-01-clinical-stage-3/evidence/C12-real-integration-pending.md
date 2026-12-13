# C12 evidence — Real integration (T37–T39): environment unavailable, exact missing cases recorded

Date: 2026-11-23. Status: **open, expected outcome per plan** ("If no
environment is available, C12 stays open with exact missing cases recorded —
that is an expected outcome, not a failure").

## Environment check (this session)

- `NIGHTINGALE_API_BASE_URL`: **unset**.
- `NIGHTINGALE_OIDC_ISSUER`: **unset** (OIDC browser login not available to
  this session; no interactive browser authorization can be performed).
- Consequence: no opt-in real test (`development_tests.rs` pattern) can run;
  no real two-profile matrix can be executed. Loopback suites remain the only
  executed verification and do not accredit the real API.

## What would run when the environment is provided (T37)

With `NIGHTINGALE_API_BASE_URL` + OIDC login and an isolated development
account, the opt-in checks exercise, with fictional data only:

1. Activation of two isolated profiles/devices (registration + access fetch
   with the twelve permission fields).
2. Snapshot with `includeClinical=true` installing all readable Stage 1–3
   views, including a composite-key `specialty_template` item.
3. Every Stage 3 block through real commands: declared medication (4
   actions), care plans/goals/actions/reviews (13), reports/results/correction
   (6), attachment upload with real byte/hash verification and bounded content
   download, specialty templates/records (6, including versioned update and
   retirement), dental findings/treatments (7, FDI/duplicates/performed
   dates), measurement series (5 kinds) and growth (4 indicators) with
   `measurements` authorization.
4. Delta, reopen, acceptance, conflict, rejection, revocation, and previous
   Stage 1–2 regression on both profiles.

## Exact missing cases (recorded pending, R01–R06 / F01–F16 real columns)

| ID | Case | Synthetic evidence already green | Missing real evidence |
|---|---|---|---|
| R01 | Two-device activation + snapshot install | request-capture + install tests | Real registration/OIDC on both profiles |
| R02 | All Stage 3 operations accepted remotely | 104-action contract fixtures + envelopes | Real acceptance + receipts per block |
| R03 | Every Stage 3 GET route vs real API | 35-route loopback inventory | Real responses parsed per route |
| R04 | Template version, report correction, attachment content, series, growth vs real API | typed DTO validation suites | Real payloads incl. correction + bytes |
| R05 | none/read/read_write across the four new permissions in Rust and API | permission suites (engine + account) | Real permission escalation/denial |
| R06 | Two-device comparison: no duplicates, no missing accepted views | reconciliation matrices | Real delta comparison across devices |
| F01–F16 | Per-feature real columns (medication→series/growth) | per-vertical scenario suites | One real run per feature block |
| S01–S13 | Recovery/adverse matrix (lost response, stale conflict, rejected intent, epoch/cursor/snapshot change, restart, independent-batch recovery) | sync matrices green incl. post-activation | Real adverse paths on two profiles |
| P01–P10 | Privacy matrix: no clinical content in real logs/diagnostics | error-surface + observability code-only checks | Real log inspection during real runs |
| T38 storage/provider limits | External storage/provider failures | controlled local outcomes | Only forceable if the environment exposes them; otherwise individually recorded as pending, never skipped into success |

## Unforceable-by-design cases

- External storage/provider failures and any provider-side limit not exposed by
  the development environment remain individually recorded as pending
  (T38 acceptance criterion), not claimed as passes.

## Closure condition

C12 closes when: (a) the environment variables above are provided, (b) the
opt-in real tests pass for every block with commands, environment, and results
recorded without secrets, (c) reopened SQLite and API state agree with no
duplicate entities or missing accepted views, and (d) the user accepts C12 —
only then may the plan status change to Completed (T39).

## Verification still green on this deliverable

- `cargo test --workspace --locked`: 463 lib tests + integration suites.
- `pnpm quality` and `pnpm build:desktop`: exit 0. `git diff --check`: clean.
- No code changes were required for this evidence; no generated artifacts or
  migrations touched.
