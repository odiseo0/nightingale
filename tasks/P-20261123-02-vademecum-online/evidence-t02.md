# T02: Contract fixtures and identifier behavior

Date: 2026-11-24. Status: complete. Depends on T01 (done, C01 approved). No generated API artifact was edited.

## What was delivered

- `src-tauri/src/tests/components/vademecum/contract_tests.rs` (new, 6 tests) pins the fixed bundle:
  - Exactly four vademecum routes exist, each GET-only, with the exact parameter sets: lists carry `page` (default 1, minimum 1), `shows` (default 100, minimum 1, maximum 500), optional `q`; only the products list carries `monographId` with the slug pattern `^[a-z0-9]+(?:-[a-z0-9]+)*$`; detail routes carry exactly one required path parameter.
  - Response code sets are exactly `200/401/403/404/422/503` on all four routes; each `200` references the expected envelope (`VademecumProductPage`, `VademecumProductResponse`, `VademecumMonographPage`, `VademecumMonographResponse`).
  - The 29 vademecum models are exactly the expected set; each has `additionalProperties: false` and `required` equal to its full property set (optionality is expressed as nullable types, 13 nullable properties via `anyOf` with `null`). A `$ref` closure from the four envelopes reaches exactly the 29 models — none missing, none orphaned.
  - Catalog context requires `schemaVersion`, `registryCutoffDate`, `medicalNotice`, `sourceSha256` with pattern `^[0-9a-f]{64}$`; the monograph document has `schemaVersion` const `1.0.0`; monograph IDs carry the slug pattern.
  - All 11 enumeration value sets are pinned verbatim (the ten from plan §7 plus the `1T/2T/3T` trimester enum), and no other vademecum model may carry an enum.
  - Manifest provenance (`api-v1.3`, source head and SHA-256) is fixed, and `capabilities.json` contains no vademecum/monograph entry: no batch action or sync projection exists.
- `src-tauri/src/platform/http.rs`:
  - New `encode_path_segment` helper builds one safe path segment through the URL path-segments API (`reqwest::Url`, a re-export of the already-locked `url` 2.5.8 — no manifest change, no new dependency). `/`, `%`, `?`, `#`, spaces and Unicode are encoded as data; empty, `.` and `..` are rejected with a controlled `ValidationError` because URL parsers normalize dot segments even when percent-encoded, so encoding them cannot preserve path semantics.
  - Unit probes cover `A/B`, `100%`, `a+b`, `a?b`, `a#b`, `a b`, `José`, `..x`, `a..`, and the rejected empty/`.`/`..` inputs.
  - Loopback wire probes prove an adversarial registration (`A/B 100%?#+ñ`) reaches the server as one encoded segment under `/v1/…`, and that list queries encode reserved characters (`q=a&b=c d+ñ` → `q=a%26b%3Dc+d%2B%C3%B1`) through the existing typed query encoder. No caller-provided base URL, redirect, or unescaped concatenation was added.

## Scope note for review

Local validation *behavior* for page 0, page size 0/501 and invalid slugs needs the component's typed inputs, which are T03 deliverables. T02 pins those bounds in the contract fixtures, rejects empty/dot identifiers at the encoder, and confirms the transport already maps malformed responses to `InvalidResponse` (existing tests). The typed-input rejection tests land with the component in T03.

## Verification results

| Check | Result |
|---|---|
| `cargo test --workspace --locked vademecum` | 6 contract tests pass |
| `cargo test --workspace --locked platform::http` | 12 pass, including the 2 new probes |
| `cargo test --workspace --locked` (full suite) | 471 passed, 0 failed, 9 ignored |
| `pnpm quality` | Passes (after `cargo fmt --all`) |
| `git diff --check` | Clean |

## Skills applied

- `$minimal-code`: reused the existing `APITransport`, loopback `Server`, and query encoder; the only new production code is one 12-line helper; `reqwest::Url` avoided a manifest change; no abstraction added.
- `$docs-first-framework-code`: `Url::path_segments_mut` verified against [url 2.5.8 docs](https://docs.rs/url/2.5.8/url/struct.Url.html#method.path_segments_mut) (the version resolved in `Cargo.lock`); the dot-segment normalization pitfall was confirmed against the WHATWG URL behavior the crate implements, and is handled by rejection with a code comment naming the reason. `RequestBuilder::query` form encoding was already cited in `send_raw` and is exercised by the new wire probe.
