# T04: Online authorization and error lifecycle

Date: 2026-11-24. Status: complete. Depends on T03 (done). No generated artifact, migration, sync or UI file was touched.

## What was delivered

- `src-tauri/src/components/vademecum/application.rs` — the four online use cases (`list_products`, `get_product`, `list_monographs`, `get_monograph`) over a `RemoteVademecumPort`. Every read:
  1. requires the cached access to be `AccessStatus::Active` (no HTTP otherwise),
  2. refreshes `GET A/access` through the port,
  3. requires the refreshed access to be active, and
  4. rejects a refreshed context that does not match the selected session.
  Owner and assistant share the same access: no role, `allowedActions` or clinical permission is consulted. Each success returns `QueryOutcome { access, value }` so the desktop layer can persist the effective response.
- `src-tauri/src/components/vademecum/adapters/online.rs` — `OnlineVademecum` implements the port over the existing `IdentityAPI.access` and the T03 `VademecumAPI`; `remote_error` maps transport failures to stable codes with a fixed local message (no remote text).
- `src-tauri/src/components/vademecum/adapters/desktop.rs` — `execute` composes one read: the scheduling `SessionGate` (reused, not duplicated) is taken before the HTTP calls, the SQLite mutex is never held across HTTP, the gate is re-verified after, the fresh access is persisted through `SqliteAccessStore.save_access`, and on failure the existing cached-access denial is applied with the identity policy: 401 disables the credential for every account, 403 disables only the selected account, anything else disables nothing.
- `VademecumError` in `domain.rs`: stable code + safe local message; remote messages, bodies, search text and source URLs never enter it.

## Test evidence (8 new tests, `authorization_tests.rs`)

| Case | Result |
|---|---|
| Owner and assistant with active access | Both complete the read; `/access` precedes the catalog call; bearer present; fresh access persisted (`status='active'`) |
| Cached `inactive`/`revoked`/`registration_required` | `PERMISSION_DENIED` with zero HTTP requests |
| Fresh access returns `revoked` | `PERMISSION_DENIED`; only `/access` called; cached grant disabled |
| Refreshed context mismatch (different user) | `PERMISSION_DENIED` |
| HTTP 401 on the read | `AUTHENTICATION_REQUIRED`; cached access disabled for **both** seeded accounts; no remote message in the error |
| HTTP 403 on the read | `PERMISSION_DENIED`; only the selected account disabled, the other stays `active` |
| 503 on refresh / connection refused | `SERVICE_UNAVAILABLE` / `TEMPORARY_FAILURE`; nothing denied, no stale content returned, address not leaked |
| Account switch mid-read (fake port mutates `identity_context`) | `PERMISSION_DENIED` from the session gate; refreshed access **not** persisted over the seeded row |

## Verification results

| Check | Result |
|---|---|
| `cargo test --workspace --locked vademecum` | 20 pass (6 contract + 6 online + 8 authorization) |
| `cargo test --workspace --locked components::identity` | 15 pass, 2 ignored (regressions green) |
| `cargo test --workspace --locked` | 485 passed, 0 failed, 9 ignored |
| `pnpm quality` | Passes (after `cargo fmt --all`) |
| `git diff --check` | Clean |

Error/log inspection: the only error surface is `VademecumError` (code + fixed message); tests assert the remote `message` (`synthetic-secret`) and the server address never appear in `Debug` output. The bearer stays in `Secret`/OS secure storage and only reaches the `Authorization` header.

## Skills applied

- `$minimal-code`: reused `SessionGate` from scheduling, `SqliteAccessStore` (save/deny), `IdentityAPI.access`, the `TestApi` loopback, and scheduling's seeded test fixtures instead of duplicating any of them; the denial policy mirrors the identity activation rule (401 → all accounts, 403 → one) in one small function.
- `$docs-first-framework-code`: no new framework pattern; the composition follows the already-cited scheduling/identity online patterns in this codebase.
