# T05: Four specific IPC commands with complete DTOs

Date: 2026-11-24. Status: complete. Depends on T04 (done). No generated artifact, migration, sync or UI file was touched.

## What was delivered

- `src-tauri/src/components/vademecum/adapters/inbound.rs` — the four specific commands `vademecum_list_products`, `vademecum_get_product`, `vademecum_list_monographs`, `vademecum_get_monograph`. Each one:
  - takes a camelCase `deny_unknown_fields` request DTO (no account/actor/device fields exist in any request; they come only from the Rust session),
  - validates inputs locally (`MonographId` slug, page ≥ 1, shows 1..=500, defaults 1/100) before any HTTP,
  - holds the identity `DesktopSession` gate across the online read, resolves config/credential/selected access through the existing identity/device ports, and
  - delegates to `desktop::execute` (T04): session gate re-verification, fresh-access persistence, cached-access denial on 401/403.
- The domain models now derive `Serialize` with the same camelCase/`deny_unknown_fields` shape, so the IPC DTO **is** the contract model: serialization cannot drop, flatten or rename a field. Enum values, explicit nulls and nested content round-trip byte-for-byte (proven by test). No tokens, permission epochs, cache APIs or clinical operations exist in any DTO.
- Registration in all three hotspots (serialized with Plan 1 per the plan): `src-tauri/src/lib.rs` invoke handler, `src-tauri/build.rs` app manifest, `src-tauri/capabilities/default.json` with one specific permission per command (`allow-vademecum-*`). Appended at the end of each list.
- `src/shared/api/vademecum.ts` — typed client exposing only the four invocations, with complete TypeScript interfaces for every DTO (29 models, all enums as literal unions). No React page, route, navigation, source opener, response store or fetch.

## Test evidence (3 new tests, `ipc_tests.rs`)

- Registration: each of the four commands exists in `build.rs`, `lib.rs` (exact module path) and `capabilities/default.json` (derived `allow-*` permission).
- Request DTOs: camelCase accepted; unknown fields, snake_case keys and non-numeric values rejected; page 0, shows 0/501 and invalid slugs produce `VALIDATION_ERROR` before any HTTP; empty monograph ID rejected; defaults 1/100 applied.
- Lossless DTO round-trip: `ProductPage`, `ProductResponse`, `MonographPage` and the full `MonographResponse` deserialize from the contract fixture and serialize back to the **exact same JSON** — every field required by the later presentation plan (catalog context, sources, provenance, review, resolution, foreign-reference scope, all nested sections, explicit nulls) survives IPC.

## Verification results

| Check | Result |
|---|---|
| `cargo test --workspace --locked vademecum` | 23 pass (6 contract + 6 online + 8 authorization + 3 IPC) |
| `cargo test --workspace --locked` | 488 passed, 0 failed, 9 ignored |
| `pnpm quality` | Passes (after `cargo fmt --all`) |
| `pnpm build:desktop` | Builds `target/debug/nightingale.exe` |
| `git diff --check` | Clean |

Manual DTO review: the TypeScript interfaces mirror the Rust DTO field-for-field (checked against the §7 inventory); no field is flattened, renamed or dropped, and no arbitrary `any`/`Value` type appears in the client.

## Skills applied

- `$minimal-code`: the models double as DTOs (one `Serialize` derive instead of a parallel DTO layer); the registration test mirrors the existing scheduling test; the `run` helper composes the four commands without duplicating session setup.
- `$docs-first-framework-code`: Tauri command/permission registration follows the project's existing, working pattern (scheduling/clinical commands); no new framework API was introduced.
