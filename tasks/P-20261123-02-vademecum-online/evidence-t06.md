# T06: Stateless, concurrent, and revocation hardening

Date: 2026-11-24. Status: complete. Depends on C02 (approved 2026-11-24). No production code changed in this task — the T03–T05 design already held the properties; T06 proves them.

## Test evidence (3 new tests, `hardening_tests.rs`)

- **Concurrent reads never mix context** — two `desktop::execute` commands (products + monographs) polled concurrently on one runtime against one session: each command receives only its own response, exactly 4 HTTP requests occur (access + read per command, proving no implicit retry — the transport also builds its client with `retry::never`), and the full-database scan finds no catalog trace afterwards.
- **Denial blocks subsequent reads without HTTP** — after a real 403 the persisted access becomes `inactive`; a later read with the stored access fails `PERMISSION_DENIED` against a zero-request server. After logout (`clear_context`) the session gate rejects before any HTTP. The full-database scan stays clean in both paths.
- **Successful reads leave no trace** — a successful product list plus a controlled invalid-response detail call, then a scan of **every row of every table** for six catalog content markers (`vademecum`, `monograph`, product name, monograph slug, registration, the 64-hex catalog fingerprint) finds nothing; `sync_outbox`, `sync_inbox`, `sync_cursor`, `sync_remote_items`, `sync_snapshot_items` and the patient/clinical/appointment views all remain empty. Only the identity access row changes, by design.

## Static inspection

| Scan | Result |
|---|---|
| `grep -ri 'vademecum\|monograph' src-tauri/migrations/ src-tauri/src/components/sync/ src-tauri/src/components/storage/` | No matches — no table, migration, Outbox operation, snapshot/delta/SSE projection, cursor or storage hook exists |
| `grep -in 'localStorage\|sessionStorage\|indexedDB\|cache\|fetch(' src/shared/api/vademecum.ts` | Only the header comment stating there is no cache; the client is four `invoke` calls |
| Component source review | `vademecum/` contains no `rusqlite` use outside `adapters/desktop.rs`, and that file only saves/denies **identity access** rows through the existing store; no response content is ever written |

## Verification results

| Check | Result |
|---|---|
| `cargo test --workspace --locked vademecum` | 26 pass |
| `cargo test --workspace --locked` | 491 passed, 0 failed, 9 ignored |
| `pnpm quality` | Passes (after `cargo fmt --all`) |
| `git diff --check` | Clean |

## Skills applied

- `$minimal-code`: no production change was needed — the task is proof, not code. The concurrency test uses a 30-line `poll_fn` join (matching the existing sync-test idiom) instead of adding a tokio/futures dev-dependency.
- `$docs-first-framework-code`: no new framework pattern.
