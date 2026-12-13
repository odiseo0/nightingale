# T03: Typed vademecum online reader

Date: 2026-11-24. Status: complete. Depends on C01 (approved). No generated artifact, migration, sync or UI file was touched.

## What was delivered

- `src-tauri/src/components/vademecum/domain.rs` — the complete response models of the 29 contract schemas as typed serde structs (`camelCase`, `deny_unknown_fields`), grouped exactly as in the bundle: catalog context, product page/response/product/reference/reference-source, monograph page/response/summary, and the full monograph document (ATC, review, sources, provenance, reference specialties, therapeutic group, pharmacological profile/sections, forms, indications, alerts, posology, contraindications, interactions, adverse effects, safety, populations/pregnancy, special populations).
  - Every field is required, matching the bundle (`required` == all properties); the 13 nullable contract fields use the existing `required_nullable` deserializer so a *missing* field fails instead of silently becoming null.
  - The 11 enumerations are exact serde enums (`snake_case`, explicit `1T/2T/3T` renames). Unknown values fail deserialization and surface as `InvalidResponse`; pending review, inferred/partial resolution and foreign-reference scope are preserved verbatim, never upgraded.
  - Typed inputs: `MonographId` (hand-rolled slug check for `^[a-z0-9]+(?:-[a-z0-9]+)*$`, no regex dependency), `PageQuery` (page ≥ 1, shows 1..=500, default 1/100), `ProductQuery` (optional `q`, optional `monographId`), `MonographQuery`.
- `src-tauri/src/components/vademecum/adapters/online.rs` — `VademecumAPI` with the four typed GET reads over the existing `APITransport`. List queries go through the existing typed query encoder; detail identifiers go through `encode_path_segment` (T02) so `/`, `%`, `?`, `#`, spaces and Unicode stay data. No base URL from callers, no writes, no persistence, no presentation.
- `src-tauri/src/tests/components/vademecum/online_tests.rs` — 6 loopback/input tests (plus the 6 T02 contract tests):
  - Product list: filters (`q` with Unicode, `monographId`, page/shows) reach the wire exactly; server order is preserved; enums, null manufacturer, foreign-reference scope/matchNote/sources and the 64-hex catalog fingerprint parse.
  - Product detail: adversarial registration `A/B 100%?#+ñ` travels as one encoded segment and the response keeps the exact registration.
  - Monograph list and detail: the complete 19-field document parses, including `off_label`, `critical`, `not_recommended` with `1T/3T` trimesters, `food` interaction, `very_rare`/`localized` adverse effect with null action/critical, `automated_table_extraction` provenance with null section, `pending_local_review` review, and null source dates.
  - Local validation without HTTP: 9 invalid slugs, page 0, shows 0/501 all fail with `ValidationError`; boundary-valid inputs pass.
  - Unknown enum value, missing required-nullable field, and unknown field each fail as `InvalidResponse` (no guessed results).
  - 401/403/404/422/503 map to `AuthenticationRequired`/`PermissionDenied`/`NotFound`/`ValidationError`/`ServiceUnavailable`; error debug output never contains the remote message.

## Static boundary review

`git status` shows changes only in `src-tauri/src/components/vademecum/`, `src-tauri/src/tests/components/vademecum/`, one module line in `components/mod.rs` and `tests/components/mod.rs`, and the T02 platform helper. No SQLite/repository/Outbox/snapshot/delta/SSE/React file was added or modified; the component performs no write of any kind.

## Verification results

| Check | Result |
|---|---|
| `cargo test --workspace --locked vademecum` | 12 pass (6 contract + 6 online/input) |
| `cargo test --workspace --locked` | 477 passed, 0 failed, 9 ignored |
| `pnpm quality` | Passes (after `cargo fmt --all`) |
| `git diff --check` | Clean |

## Skills applied

- `$minimal-code`: reused `APITransport`, `request_with_query`, `required_nullable`, the loopback `Server`, and the T02 encoder; slug validation is a 6-line byte check instead of a new regex dependency; no abstraction beyond the contract models was added.
- `$docs-first-framework-code`: serde patterns follow the project's existing, already-cited usage ([serde field attributes](https://serde.rs/field-attrs.html#deserialize_with)); the URL segment encoding source remains cited at `encode_path_segment`. No new framework pattern was introduced.
