# Task list: P-20261123-02-vademecum-online

**Plan:** [plan.md](plan.md)  
**Plan status:** Approved (2026-11-24)
**Created:** 2026-11-23  
**Migration reservation:** none—this component must not add SQLite tables or sync state  
**Integration owner:** one sequential desktop integrator for online transport, commands, and capabilities

The user must approve this plan before T01. Work then proceeds sequentially, one task at a time, with user review at every checkpoint. Planning files are the only files created by this draft; no implementation is authorized yet.

**This stage contains no UX/UI work.** Do not add React pages/routes/navigation, design prototypes, UI tests, visual reviews, accessibility reviews, or external-source opening behavior. The deliverable is the Rust online reader, typed IPC/DTOs, a typed TypeScript client, and command-level verification.

Before each code task, trace the real flow and apply `$minimal-code`; use `$docs-first-framework-code` for non-trivial framework/library and URL/HTTP/Tauri patterns. Use fictional data only. Do not edit generated API artifacts or Plan 1 files to make this plan pass.

## T01 · Confirm scope, provenance, and component boundaries

**Status:** Done (2026-11-24) — see [evidence-t01.md](evidence-t01.md); boundary pending user approval at C01
**Depends on:** Approved plan  
**Size:** S

**Acceptance criteria:**

- [x] Record the fixed source head/hash, four GET routes, 29 models, active-release requirement, exclusions, and independence from Clinical Stage 3.
- [x] Confirm the new `vademecum` Rust owner, typed TypeScript client, no UX/UI work, no migration/persistence/clinical permission/patient association, and serialized Plan 1/2 registration hotspots.
- [x] Confirm that real completion requires a matching API/OIDC environment with an active catalog release and that visual V02 acceptance remains deferred.

**Verification:**

- [x] Compare scope with generated OpenAPI/models and `desktop-api-v1.3.md` V01–V05.
- [x] Search the product to confirm there is no existing vademecum implementation or duplicate plan.
- [x] `git diff --check` and user approval of the backend-only component boundary.

**Files:** `tasks/P-20261123-02-vademecum-online/` evidence only.

## T02 · Pin contract fixtures and identifier behavior

**Status:** Done (2026-11-24) — see [evidence-t02.md](evidence-t02.md); typed-input rejection tests land with the component in T03
**Depends on:** T01  
**Size:** M

**Acceptance criteria:**

- [x] Fixtures verify all four routes, 29 models, required/nullable fields, enums, catalog context, and manifest/source fingerprints without accepting unknown fields.
- [x] Request probes prove exact query encoding and safe detail paths for `/`, `%`, `+`, `?`, `#`, spaces, Unicode, and dot-like registrations.
- [x] Invalid slugs, page 0, page size 0/501, empty input, and malformed responses produce controlled errors rather than guessed results.

**Verification:**

- [x] Focused Rust contract and URL tests pass with no generated artifact edited.
- [x] `pnpm quality` passes and existing transport regressions remain green.
- [x] Review proves no caller-controlled base URL, redirect, unescaped path concatenation, or invented search field.

**Files:** `src-tauri/src/tests/components/vademecum/`, `platform/http.rs` tests, plan contract evidence.

## C01 · Contract baseline

- [x] All models/routes/identifiers and backend-only scope are accepted.
- [x] No-persistence, no-clinical-effect, no-UI, and deferred-visual-V02 rules are explicit.
- [x] User approves implementation of the online reader and IPC.

## T03 · Implement the typed vademecum online reader

**Status:** Done (2026-11-24) — see [evidence-t03.md](evidence-t03.md)
**Depends on:** C01  
**Size:** M

**Acceptance criteria:**

- [x] Production models cover all 29 schemas and four typed reads with exact envelopes, required/nullable fields, enums, and safe errors.
- [x] List queries and detail paths use safe encoding and preserve exact registration/monograph identity and server order.
- [x] The component performs no writes, persistence, projection, patient lookup, arbitrary remote operation, or presentation work.

**Verification:**

- [x] Loopback tests cover every route, valid/invalid model, pagination/filter combination, and adversarial identifier.
- [x] `cargo test --workspace --locked components::vademecum` and `pnpm quality` pass.
- [x] Static review confirms no SQLite/repository/Outbox/snapshot/delta/SSE/React code is added.

**Files:** `src-tauri/src/components/vademecum/`, `components/mod.rs`, online tests.

## T04 · Implement online authorization and error lifecycle

**Status:** Done (2026-11-24) — see [evidence-t04.md](evidence-t04.md)
**Depends on:** T03  
**Size:** M

**Acceptance criteria:**

- [x] Selected account/device credential and fresh `A/access` must be active and consistent before any read, without consulting clinical permissions or role-derived grants.
- [x] 401/403 apply cached-access denial, while 404/422/503/offline/malformed responses retain distinct stable codes and correlation-safe messages.
- [x] Session gate protects context setup, no SQLite lock covers HTTP, and account/logout/revocation prevents subsequent reads.

**Verification:**

- [x] Tests cover owner/assistant active access, inactive/revoked/registration-required, account mismatch, and every HTTP outcome.
- [x] `cargo test --workspace --locked components::vademecum components::identity` and `pnpm quality` pass.
- [x] Inspect errors/logs for no bearer, remote body/message/details, search text, or source URL leakage.

**Files:** `vademecum/adapters/online.rs`, `identity/`, `devices/`, `platform/http.rs`, tests.

## T05 · Register four specific IPC commands with complete DTOs

**Status:** Done (2026-11-24) — see [evidence-t05.md](evidence-t05.md)
**Depends on:** T04  
**Size:** M

**Acceptance criteria:**

- [x] `vademecum_list_products`, `vademecum_get_product`, `vademecum_list_monographs`, and `vademecum_get_monograph` use typed DTOs with unknown fields denied and session-derived scope.
- [x] Commands and permissions are registered consistently in `lib.rs`, `build.rs`, and `capabilities/default.json`, with a typed TypeScript client and no React feature or navigation.
- [x] DTOs preserve complete product/monograph/catalog/source/provenance/review/resolution content without arbitrary JSON, tokens, epochs, cache APIs, or clinical operations.

**Verification:**

- [x] IPC serialization/permission/denial tests cover all commands, page bounds, IDs, inactive sessions, and every nested DTO field.
- [x] `pnpm quality` and `pnpm build:desktop` pass.
- [x] Manual command/DTO review confirms no field required by the later presentation plan is lost or flattened.

**Files:** `vademecum/adapters/inbound.rs`, Tauri registration/capabilities, `src/shared/api/vademecum.ts`, IPC tests.

## C02 · Online reader and IPC

- [x] Four typed reads and commands pass loopback and permission tests.
- [x] Online authorization, errors, identifier safety, complete DTOs, and no-persistence boundaries are proven.
- [x] User approves the backend component foundation.

## T06 · Harden stateless, concurrent, and revocation behavior

**Status:** Done (2026-11-24) — see [evidence-t06.md](evidence-t06.md)
**Depends on:** C02  
**Size:** M

**Acceptance criteria:**

- [x] Concurrent commands cannot mix account context, and account switch/logout/revocation blocks subsequent reads without retaining component response state.
- [x] Offline/refresh failure returns unavailable rather than stale content or a real empty result, with no implicit retry or duplicate side effect.
- [x] No response reaches SQLite, local/session storage, global entity stores, service workers, Outbox/sync, diagnostics, or patient/medication state.

**Verification:**

- [x] Concurrent, offline, account-change, revocation, and direct-command tests pass with no side effects.
- [x] Static schema/storage/sync inspection and `pnpm quality` prove no persistence or clinical write path.
- [x] Reopen SQLite/storage/sync inspection confirms no vademecum rows, operations, cursors, projections, or cached responses.

**Files:** Rust session handling and persistence/privacy tests.

## T07 · Verify complete IPC content and acceptance matrices

**Status:** Done (2026-11-24) — see [evidence-t07.md](evidence-t07.md)
**Depends on:** T06  
**Size:** M

**Acceptance criteria:**

- [x] Command-level fixtures assert every product field and every monograph section/nested field, including catalog context, nullable values, sources, provenance, resolution, and review.
- [x] V01/V03/V04 matrices cover all routes, search/filter/order/pagination, HTTP errors, unavailable release, malformed response, and no side effects.
- [x] V02 evidence is explicitly limited to lossless DTO preservation; no visual presentation or accessibility acceptance is claimed.

**Verification:**

- [x] Focused IPC content tests cover all enums, empty arrays, nulls, long text, and exact source dates/URLs without opening them.
- [x] `cargo test --workspace --locked components::vademecum` and `pnpm quality` pass.
- [x] Review confirms no clinical effect and no missing content required by a later UI plan.

**Files:** IPC/content fixtures, acceptance evidence.

## T08 · Document backend behavior and synthetic evidence

**Status:** Done (2026-11-24) — see [evidence-t08.md](evidence-t08.md)
**Depends on:** T07  
**Size:** S

**Acceptance criteria:**

- [x] A current vademecum component guide documents four routes, typed IPC, online authorization, complete DTOs, errors, no-persistence/no-clinical-effect limits, and deferred UI work.
- [x] V01/V03/V04 have complete contract/loopback/IPC evidence, V02 is marked DTO-only, and V05 is marked pending real verification.
- [x] No guide claims screens, visual accessibility, cache, clinical permission, production readiness, or unexecuted integration.

**Verification:**

- [x] Check documentation links, obsolete claims, and `git diff --check`.
- [x] Run `pnpm quality` and `pnpm build:desktop`; compare the no-persistence statement with actual code and schema.
- [ ] User reviews C03 before real-environment closure.

**Files:** `docs/technical/components/vademecum.md`, `docs/operations/development.md`, `README.md`, plan evidence.

## C03 · Resilience and evidence

- [x] Stateless/concurrent/revocation behavior and complete DTO/no-side-effect matrices are accepted.
- [x] Documentation and synthetic evidence are complete, with visual V02 explicitly deferred.
- [x] User authorizes final real-environment verification (2026-11-24; environment with active catalog release not yet available — user will provide it).

## T09 · Execute the real API/OIDC command journey

**Status:** In progress — opt-in test `development_tests.rs` written and compiling (2026-11-24); real run pending a matching development API/OIDC with an active catalog release (user will provide the environment)
**Depends on:** C03 and a matching development API/OIDC with active catalog release  
**Size:** M

**Acceptance criteria:**

- [ ] Owner and assistant complete authenticated product/monograph searches, filters, pagination, direct product detail, product-to-monograph command calls, and complete DTO verification with fictional catalog data.
- [ ] Real responses preserve all catalog context and product/monograph/source/provenance/review/resolution/foreign-reference content without desktop persistence or clinical side effects.
- [ ] V05 passes at the command level with commands, environment, observed results, and no credentials, screens, or real patient data recorded.

**Verification:**

- [ ] Real opt-in tests for all four routes and the complete command journey pass against the matching source/catalog release.
- [ ] Reopen SQLite/storage/sync inspection proves no vademecum rows, operations, cursors, projections, or cached responses.
- [ ] If no active release or matching environment exists, V05 remains open and loopback is not substituted.

**Files:** `src-tauri/src/tests/components/vademecum/development_tests.rs`, real-environment evidence.

## T10 · Execute real adverse cases and final acceptance

**Status:** Todo  
**Depends on:** T09  
**Size:** M

**Acceptance criteria:**

- [ ] Real 404/422/503/offline/revocation/account-change behavior is verified where forceable, with unforceable provider cases individually recorded rather than skipped into success.
- [ ] Final code, documentation, privacy, and real/synthetic evidence agree; V01/V03/V04/V05 pass and V02 remains explicitly DTO-only or the plan remains open with exact unresolved cases.
- [ ] User accepts C04 and the completed online reader/IPC component, independently of Plan 1 and without a UX/UI claim.

**Verification:**

- [ ] `pnpm quality`, `pnpm build:desktop`, focused real/synthetic tests, and `git diff --check` pass on the final deliverable.
- [ ] `git status --short` and final diff contain only approved work, preserve user changes, and leave generated contracts/migrations untouched.
- [ ] Final handoff lists actual backend behavior, evidence, environment, limitations, and deferred visual presentation.

**Files:** final plan evidence and current component/development guides.

## C04 · Real integration and closure

- [ ] Real command-level search → product → monograph and adverse behavior are accepted.
- [ ] Final quality, privacy, no-persistence, and documentation checks pass.
- [ ] User accepts the final checkpoint; only then may the plan status change to Completed.
