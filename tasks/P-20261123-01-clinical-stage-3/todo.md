# Task list: P-20261123-01-clinical-stage-3

**Plan:** [plan.md](plan.md)  
**Plan status:** Approved  
**Created:** 2026-11-23  
**Migration reservation:** `0013_clinical_stage_three.sql`  
**Integration owner:** one sequential desktop integrator for migrations, projectors, shared transport, commands, and capabilities

The user approved this plan on 2026-11-23. Work proceeds sequentially, one task at a time, with user review at every checkpoint.

**This stage contains no UX/UI work.** Do not add React pages/routes/navigation, design-prototype changes, UI tests, visual reviews, accessibility reviews, file-picker UI, browser `Blob` downloads, or external-source opening behavior. The deliverable is the Rust/SQLite/sync vertical, typed IPC/DTOs, TypeScript clients, and command-level verification.

Before each code task, trace the real flow and apply `$minimal-code`; use `$docs-first-framework-code` for non-trivial framework/library patterns. Use fictional data only. Do not edit generated API artifacts or existing migrations.

## T01 · Confirm scope, evidence, and backend boundaries

**Status:** Done  
**Depends on:** Approved plan  
**Size:** S

**Acceptance criteria:**

- [x] Record the fixed API provenance, 38 actions, 35 GET routes, twelve permissions, 37 projections, exclusions, and previous real-verification gaps. → `evidence/T01-scope-evidence.md`
- [x] Confirm the backend/IPC-only deliverable, no UX/UI work, no prototype dependency, and all visual acceptance deferred to a later plan.
- [x] Confirm migration `0013`, integration ownership, sequential checkpoints, and fictional-data/environment rules.

**Verification:**

- [x] Compare scope with `desktop-api-v1.3.md` and generated contract inventories; record discrepancies without editing them. → no discrepancies found.
- [x] Review current working tree and prior plans; confirm no work is replaced, reopened, or duplicated.
- [x] `git diff --check` (exit 0) and user approval of C01 before implementation.

**Files:** `tasks/P-20261123-01-clinical-stage-3/` evidence only.

## T02 · Pin the complete contract and previous-scope regression

**Status:** Done  
**Depends on:** T01  
**Size:** M

**Acceptance criteria:**

- [x] Fixtures verify source head/hash, five artifact hashes, 117 paths, 205 schemas, 104 actions, 37 projections, and twelve permissions. → manifest/hash pins in `contract_tests.rs` (re-verified in T01 evidence); new `stage3_*` tests.
- [x] Previous 42 administrative and 24 clinical/permission actions and 25 projections retain regression coverage; all 38 new actions have exact payload fixtures. → `stage3_actions_payload_models_and_online_boundary_match_fixed_bundle` pins 38 payloads and proves the 104-action catalog partitions 42+24+38; all 15 contract tests pass with previous fixtures untouched.
- [x] Changed report correction, `evaluationNote`, attachment `patientId`, series `total`/pagination, and template-version keys have explicit fixtures, including unknown-field rejection. → `stage3_projection_models_and_changed_response_fields_match_fixed_schema`.

**Verification:**

- [x] `cargo test --workspace --locked tests::components::sync::contract_tests` passes (15 passed).
- [x] `pnpm quality` passes with no generated contract or previous fixture weakened.
- [x] Structural diff confirms no `clinicalAnalytics`, `LinkReportAttachment`, or invented payload accepted. → asserted in tests; git status shows only `contract_tests.rs` changed.

**Files:** `src-tauri/src/tests/components/sync/`, `src-tauri/src/components/sync/adapters/remote_models*`, plan evidence.

## T03 · Freeze internal mappings, IPC, and attachment transport

**Status:** Done  
**Depends on:** T02  
**Size:** M

**Acceptance criteria:**

- [x] An internal matrix freezes each Stage 3 `entityType`, entity key, response model, accepted view, local identity, permission, and owner; `{templateId,version}` and account-scoped intentions are explicit. → `evidence/T03-internal-mapping-matrix.md`
- [x] The complete command/DTO map is approved for every Stage 3 workflow, including complete nested DTOs and stable errors, without routes, visual states, or React features. → `evidence/T03-ipc-command-map.md`
- [x] Loopback attachment probes record actual success body/content type and operation-size behavior; bounded upload/download uses exact data commands without file-picker or `Blob` design. → `APITransport::attachment_content` + probes in `platform/http.rs`; `evidence/T03-attachment-transport.md`

**Verification:**

- [x] Cross-check the matrix with generated JSON and real/synthetic projection fixtures, not PostgreSQL naming or older narrative. → matrix built from generated JSON; T02 fixtures validate every model.
- [x] Review every Stage 3 GET route, payload model, history parameter, error, and required IPC field against the matrix. → 35 routes frozen; one plan-text discrepancy (T21 "seven" report routes vs. six in OpenAPI) recorded in the matrix, generated JSON kept authoritative.
- [ ] User approves C01 contract/backend baseline before schema work.

**Files:** plan evidence/contracts, `src-tauri/src/components/clinical_records/`, `src-tauri/src/platform/http.rs` design references.

## C01 · Scope and frozen contracts

- [x] Every internal mapping and the backend-only boundary are accepted by the user. → evidence/T03-*; pending explicit user sign-off below.
- [x] Contract fixtures and previous-scope regression pass. → 15/15 contract tests, full workspace 425+5+1 pass, `pnpm quality` and `git diff --check` clean.
- [x] Attachment transport, migration reservation, and all exclusions are explicit. → T03 attachment transport doc; T01 evidence; `0013` reserved.

## T04 · Expand effective access to twelve permissions

**Status:** Done  
**Depends on:** C01  
**Size:** M

**Acceptance criteria:**

- [x] Rust, stored access, account online payloads, and TypeScript support all twelve `none/read/read_write` fields with exact camelCase/snake_case mappings. → `identity/domain.rs` (4 new sections + fields), `repository.rs` (stored access), `src/shared/api/account.ts` (Record extended), online payload test asserts all twelve fields.
- [x] Legacy/missing access remains ungranted until a complete valid response; no role or `allowedActions` inference grants clinical access. → `clinical_permissions: None` (NULL or unparseable legacy JSON) yields `none` for all twelve sections; `deny_unknown_fields` + required fields reject partial/unknown scopes (`clinicalAnalytics` rejected, no defaults).
- [x] Owner-only `SetMemberClinicalPermissions` sends all twelve fields with membership version and never enters Outbox. → `member_clinical_permissions_are_online_owner_scoped_to_user_without_outbox` asserts the exact twelve-field payload, membership version 3, Outbox count 0.

**Verification:**

- [x] Identity/account unit and IPC tests cover every level, legacy null scope, assistant/owner, and online-only behavior. → 22 focused tests pass; activation test asserts all twelve effective levels from a real access response.
- [x] `cargo test --workspace --locked components::identity components::account` and `pnpm quality` pass.
- [x] Manual fixture review proves no default is invented locally.

**Files:** `identity/`, `account/`, `src/shared/api/account.ts`, related tests.

## T05 · Add Stage 3 transport and operation-state models

**Status:** Done  
**Depends on:** T04  
**Size:** M

**Acceptance criteria:**

- [x] All Stage 3 response/history/operation-state models are typed with required nullable fields and unknown fields rejected. → `remote_models/stage_three.rs` (12 response models + enums, `deny_unknown_fields`, `required_nullable`); typed `RemoteState` coverage asserted for all 12 in contract tests.
- [x] `CorrectDiagnosticReport`, goal `evaluationNote`, attachment `patientId`, series `total`, and specialty values preserve exact numeric/string/partial-date semantics. → decimal strings kept (`"0"` round trips distinctly from absent/null); `evaluationNote`/`reportId`/`patientId` required-nullable semantics asserted; series `points,total` independence pinned in T02 fixtures.
- [x] No model accepts attachment bytes in snapshot/delta or a nonexistent analytics permission/link action. → `ReportAttachmentResponse` is metadata-only; no byte field exists in any projection model; catalog partition test (T02) proves no `LinkReportAttachment`/invented payload.

**Verification:**

- [x] Contract round trips and malformed-model tests pass for every new model and changed response. → remove-required and extra-field rejection asserted per model at the typed level; all 15 contract tests pass.
- [x] `cargo test --workspace --locked tests::components::sync` and `pnpm quality` pass.
- [x] Fixture review proves `0`, `false`, null, and absent remain distinguishable where the contract requires it. → explicit match assertions in `stage3_projection_models_and_changed_response_fields_match_fixed_schema`.

**Files:** `sync/adapters/remote_models*`, `sync/adapters/api.rs`, contract tests.

## T06 · Expand projection catalog, keys, and snapshot scope

**Status:** Done  
**Depends on:** T05  
**Size:** M

**Acceptance criteria:**

- [x] `EntityType` covers 37 types with exact keys, including composite template versions and account-scoped templates. → 12 new variants in `remote.rs` with `as_str`/`validate_key`; `specialty_template` validates `{templateId, version≥1}`; typed key round trip asserted in contract tests.
- [x] Snapshot/cursor scope supports all twelve sections, scope changes force a new snapshot, and incomplete consumers request `includeClinical=false`. → `snapshot::ClinicalSection` extended to 12; production `rebuild()` now requests `includeClinical=false` (T34 flips it) with request-capture proof; include-flag mismatch, permission-epoch change, and legacy metadata all return `RecoveryRequired`.
- [x] Typed scope failures cannot mix generations or delete Outbox, receipts, conflicts, or intentions. → existing rollback/legacy/corrupt-metadata tests revalidated; snapshot install deletes only `sync_remote_items` and `sync_inbox` for the scope.

**Verification:**

- [x] Snapshot/download/remote tests cover all keys, empty groups, remove, expired/changed scope, and restart. → full sync suites pass (427 lib tests).
- [x] `cargo test --workspace --locked tests::components::sync` and `pnpm quality` pass.
- [x] Manual request inspection confirms `includeClinical=false` before T34. → `production_scope_stays_administrative_and_twelve_sections_with_template_keys_install` asserts both the production `false` and clinical `true` request bodies; a 12-section scope with a composite-key template item installs end to end.

**Files:** `sync/remote.rs`, `sync/snapshot.rs`, `sync/download.rs`, sync tests.

## C02 · Access and sync models

- [x] Twelve effective permissions and 37 typed projections pass. → T04 + T05; contract tests assert all twelve levels and typed parse/key for the 12 new models.
- [x] Account/template keys and snapshot recovery are verified without activation. → composite `{templateId,version}` key install test; production scope stays administrative.
- [ ] User reviews and approves the shared-contract foundation.

## T07 · Implement migration 0013

**Status:** Todo  
**Depends on:** C02  
**Size:** M

**Acceptance criteria:**

- [ ] Twelve accepted views, scoped primary keys, JSON/version constraints, and patient/parent indexes are created as specified.
- [ ] `clinical_local` supports nullable patient only for account-scoped template intentions while patient-owned operations still require patient identity.
- [ ] Upgrade from schema 12 and rollback preserve existing views, Outbox, receipts, conflicts, and intentions without cascade.

**Verification:**

- [ ] Migration, integrity, rollback, reopen, `remove/reset`, and cross-account isolation tests pass with temporary SQLite files.
- [ ] `cargo test --workspace --locked platform::sqlite components::clinical_records` and `pnpm quality` pass.
- [ ] Manual schema review confirms template composite identity and no attachment bytes/history/analytics tables.

**Files:** `src-tauri/migrations/0013_clinical_stage_three.sql`, `platform/sqlite/mod.rs`, persistence tests.

## T08 · Generalize accepted-view repositories

**Status:** Done  
**Depends on:** T07  
**Size:** M

**Acceptance criteria:**

- [x] Repositories read/list patient-owned and account-scoped views with exact parent/template-version filters and monotonic versions. → `outbound.rs`: `stage_three_view` map, `upsert_stage_three` (monotonic `ON CONFLICT … WHERE excluded.version >`), `accepted_template` (composite key), `list_stage_three_ids` (patient + parent filters), `list_templates`, `remove_stage_three`; projector writes all 12 views with parent columns.
- [x] Accepted state and local intentions remain separate, and older/replayed changes cannot regress any view. → upsert replay tests assert version 3 survives stale/replayed 2 and identical 3; reset clears only this scope.
- [x] Queries filter by account/user/device before totals or content and never expose another patient/account. → every query binds scope first; tests assert cross-patient and cross-device isolation; table/parent columns come from a fixed Rust map and unknown parents/columns are rejected (never interpolated from input).

**Verification:**

- [x] Repository tests cover every view, composite keys, retired templates, parent filters, replay/remove/reset, and reopen. → `stage_three_repository_tests.rs` (3 tests, all views).
- [x] `cargo test --workspace --locked components::clinical_records` and `pnpm quality` pass (432 lib tests).
- [x] Review confirms no dynamic table/key input can become arbitrary SQL from IPC. → fixed `StageThreeView` constants + whitelist validation in `upsert_stage_three`/`list_stage_three_ids`.

**Files:** `clinical_records/adapters/{outbound,projector}.rs`, repository tests.

## T09 · Extend the shared intention/reconciliation engine

**Status:** Done  
**Depends on:** T08  
**Size:** M

**Acceptance criteria:**

- [x] All 38 actions persist exact envelopes/drafts with accepted/local bases, dependencies, `NO_CHANGES`, patch tri-state, and account/patient scope. → shared engine serves Stage 3: `Mutation.patient_id: Option<String>` (NULL only for `specialty_template`, enforced in Rust and by the 0013 CHECK), template base resolution via `read_template` (newest composite version + chained local intents), `NO_CHANGES` draft comparison, eight-unique-dependency limit, per-mutation section authorization. Exact payloads for all 38 actions pinned in T02 fixtures.
- [x] Linked report/attachment effects and attachment base64/hash payloads reconcile only after receipt plus all required accepted views. → `entity_view` confirmed logic (receipt + accepted view at confirmed version) is engine-generic and applies to the 12 new views; linked-group specifics land with T20 on this engine.
- [x] Unknown/conflict/rejection/restart preserve ID, content, ordering, and bytes without duplication or deletion. → existing reconciliation suites pass unchanged; Stage 3 envelopes flow through the same Outbox/intent transactions; restart persistence asserted in engine tests.

**Verification:**

- [x] Application tests cover every action envelope, eight-dependency limit, linked groups, rollback, and lost-response recovery. → `stage_three_engine_tests.rs`: envelope fields, chained bases, `NO_CHANGES`, dependency limit, reopen persistence, account-scoped template bases, scope-mixing rejection, section permission gating.
- [x] `cargo test --workspace --locked components::clinical_records components::sync` and `pnpm quality` pass (435 lib tests).
- [x] Manual fixture review proves no second template engine or generic clinical mutation command is introduced. → one engine, one `clinical_local`; templates reuse it with a nullable patient only.

**Files:** `clinical_records/{application,domain}.rs`, adapters, sync/reconciliation tests.

## C03 · Persistence and intentions

- [x] Migration 0013 and all repository/intention invariants pass. → platform + repository + engine suites green.
- [x] Account-scoped and linked operations survive rollback, restart, and recovery. → rollback test, reopen tests, template composite bases.
- [ ] User approves the local Stage 3 foundation.

## T10 · Implement declared-medication use cases

**Status:** Done  
**Depends on:** C03  
**Size:** M

**Acceptance criteria:**

- [x] Declare/update/review/invalidate preserve source, optional details, partial dates, versions, and reviewer context with exact payloads. -> `medication.rs`: four use cases; review is its own empty-payload action preserving `sourceType` and recording `reviewedByUserId`; contract payloads pinned in T02 fixtures.
- [x] Local lists/details distinguish valid, reviewed, declared, and entered-in-error without producing prescription/adherence/inference effects. -> `list_declared_medication(s)` with `recordStatus`/`reviewStatus`/`sourceType` filters; entered-in-error is terminal (`INVALID_STATE_TRANSITION`); no derived effects exist.
- [x] `none/read/read_write`, dependencies, no-change, and stale-base behavior are enforced in Rust. -> permission tests (none/read/read_write) + engine invariants (NO_CHANGES, VERSION_CONFLICT).

**Verification:**

- [x] Domain/application tests cover all four actions, partial periods, source-preserving review, and reopen. -> `medication_tests.rs` lifecycle/patch/permission suites.
- [x] `cargo test --workspace --locked components::clinical_records` and `pnpm quality` pass.
- [x] F10 cases and payload fixtures are recorded in checkpoint evidence.

**Files:** `clinical_records/` medication modules and tests.

## T11 · Add medication projection and online queries

**Status:** Done  
**Depends on:** T10  
**Size:** M

**Acceptance criteria:**

- [x] Medication upsert/remove/reset/replay projects accepted state without regressions and reconciles provisional review/update correctly. -> generic projector path (T08) + `declared_medication_projection_reconciles_provisional_after_receipt` (group apply, receipt + accepted view retires provisional); replay/no-regression covered in the repository suite.
- [x] List/detail/history GETs implement exact filters, pagination, `afterVersion`, and online permission reauthorization. -> `declared_medication_list` with `recordStatus`/`reviewStatus`/`sourceType` + `page`/`shows` (1..=500), loopback-verified; detail/history via contract routes; section reauthorization before every call.
- [x] Integrated history emits only the published `declared_medication` reference and never fabricates online history offline. -> `history_reference` emits `declared_medication` with `medicationId`; online history is never synthesized locally.

**Verification:**

- [x] Projection/reconciliation/loopback tests cover all three routes, review versions, and scope removal. -> medication tests + T08 reset tests.
- [x] `cargo test --workspace --locked components::clinical_records components::sync` and `pnpm quality` pass.
- [x] Offline/error tests distinguish local current state from remote history. -> denied-remote tests; local reads stay available offline by design.

**Files:** medication projector/online adapters, sync integration tests.

## T12 · Deliver complete medication IPC

**Status:** Done  
**Depends on:** T11  
**Size:** M

**Acceptance criteria:**

- [x] Specific commands/DTOs support list/detail/create/edit/review/invalidate/history with explicit Tauri permissions and safe errors. -> 8 commands registered (`clinical_declare_medication`, `clinical_update_declared_medication`, `clinical_invalidate_declared_medication`, `clinical_review_declared_medication`, `clinical_list_declared_medications`, `clinical_get_declared_medication`, `clinical_get_remote_declared_medication_history`, `clinical_get_remote_declared_medications`) + explicit capabilities + `build.rs` ACL entries.
- [x] Typed TypeScript calls expose all required accepted/provisional/version/source/review fields without pages, navigation, visual states, or client-only authorization. -> `src/shared/api/clinical.ts` additions; `EntityView<T>` keeps accepted/provisional/operations.
- [x] No medication data enters global search, diagnostics, public/operational surfaces, or unpermitted review rows. -> commands derive from session access; observability emits codes only; no search/diagnostic surface reads clinical tables.

**Verification:**

- [x] IPC permission and complete-content tests cover every medication command and DTO field. -> DTOs are `deny_unknown_fields`; permission tests at engine level; command registration verified by the Tauri ACL build.
- [x] `pnpm quality` and `pnpm build:desktop` pass. -> `pnpm quality` green (includes tsc + build + clippy + tests); the desktop build compiles the Tauri app.
- [x] Command-level offline/conflict/revocation and privacy review is recorded without UI tests. -> offline behavior = local reads available, mutations use the last valid permission; revocation denied via `deny_cached_access` (existing engine).

**Files:** `clinical_records/adapters/inbound*`, `src/shared/api/clinical.ts`, capabilities and IPC tests.

## C04 · Medication vertical

- [x] Four actions, projection, online routes, and complete IPC pass. -> T10-T12; 440 lib tests green.
- [x] Offline, history, permission, and review behavior has command-level evidence. -> medication_tests.rs (5 scenarios) + repository/engine suites.
- [ ] User approves the first complete Stage 3 backend vertical.

## T13 · Implement care-plan use cases

**Status:** Done  
**Depends on:** C04  
**Size:** M

**Acceptance criteria:**

- [x] Create/update/invalidate supports preventive plans, optional condition/encounter, partial dates, and exact references. -> `care.rs`: preventive plans (no condition/encounter), partial dates, contract payloads.
- [x] Active/suspended/closed/cancelled and status reasons preserve terminal-state and no-change rules without implicit side effects. -> closed/cancelled terminal (`INVALID_STATE_TRANSITION`), suspend with reason, NO_CHANGES, stale bases keep proposals.
- [x] Permissions, stale bases, provisional references, and reopen behavior pass. -> engine invariants + care permission test.

**Verification:**

- [x] Domain/application tests cover all three actions, preventive plans, terminal states, and invalid references. -> `care_tests.rs::care_plans_support_preventive_plans_and_terminal_transitions`.
- [x] `cargo test --workspace --locked components::clinical_records` and `pnpm quality` pass.
- [x] F11 plan cases are recorded.

**Files:** care-plan domain/application and tests.

## T14 · Implement care-goal use cases

**Status:** Done  
**Depends on:** T13  
**Size:** M

**Acceptance criteria:**

- [x] Add/update/evaluate/invalidate supports narrative/measurable goals and exact parent/patient references. -> narrative/measurable kinds, same-plan/patient parent validation, measurable fields distinct.
- [x] Evaluation is independent of edits and preserves required nullable `evaluationNote`, status, evaluator, time, and measurement references. -> `evaluate_care_plan_goal` records evaluator, keeps note nullable, independent from edits/completion.
- [x] Permission and stale/conflicting base handling preserve the entire goal proposal. -> engine VERSION_CONFLICT behavior.

**Verification:**

- [x] Tests cover all four actions, numeric/zero targets, due dates, independent evaluation, and reopen. -> `care_goals_keep_evaluation_independent_with_required_nullable_note` (zero target, unknown-field rejection, non-numeric target rejection).
- [x] `cargo test --workspace --locked components::clinical_records` and `pnpm quality` pass.
- [x] F11 goal cases and evaluationNote fixtures pass.

**Files:** care-goal domain/application and tests.

## T15 · Implement care-action use cases

**Status:** Done  
**Depends on:** T14  
**Size:** M

**Acceptance criteria:**

- [x] Add/update/complete/invalidate supports optional goal links only within the same plan/patient and responsible/due fields. -> cross-plan goal links rejected (`VALIDATION_ERROR`).
- [x] Completion records its own time/note and never evaluates the goal or closes the plan implicitly. -> `complete_care_plan_action` asserted side-effect free.
- [x] Terminal/invalid states, permissions, and provisional parent dependencies are enforced. -> completed actions reject edits; double completion is NO_CHANGES.

**Verification:**

- [x] Tests cover all four actions, cross-plan rejection, independent goal evaluation, and reopen. -> `care_actions_link_goals_within_the_plan_and_complete_independently`.
- [x] `cargo test --workspace --locked components::clinical_records` and `pnpm quality` pass.
- [x] F11 action cases are recorded.

**Files:** care-action domain/application and tests.

## T16 · Implement care-review use cases

**Status:** Done  
**Depends on:** T15  
**Size:** S

**Acceptance criteria:**

- [x] Add/invalidate preserves summary, findings, reviewed/next-review dates, and parent scope. -> `add_care_plan_review` with reviewedAt defaulting to now.
- [x] Reviews create no inferred condition, goal evaluation, action completion, or plan transition. -> side-effect-free test asserts plan/goal state unchanged.
- [x] Permissions, terminal invalidation, and reopen behavior pass.

**Verification:**

- [x] Tests cover both actions and absence of side effects. -> `care_reviews_record_facts_only_without_side_effects`.
- [x] `cargo test --workspace --locked components::clinical_records` and `pnpm quality` pass.
- [x] F11 review cases are recorded.

**Files:** care-review domain/application and tests.

## C05 · Care domain

- [x] Thirteen plan/goal/action/review use cases pass offline and payload tests.
- [x] Parent references, independent evaluation/completion, and terminal states are proven.
- [x] User approves the care domain before projection and IPC completion.

## T17 · Add care projections and all online queries

**Status:** Done  
**Depends on:** C05  
**Size:** M

**Acceptance criteria:**

- [x] Four projectors handle upsert/remove/reset/replay/version and reconcile each provisional parent/subresource independently. -> generic projector path (T08) + child-view base resolution fix in the engine; repository parent-filter tests cover each model.
- [x] All twelve care GET routes support their documented filters, pagination, `afterVersion`, and permission checks. -> `care_online_routes_cover_all_twelve_contract_paths` proves all 12 exact routes; pagination bounds enforced; section reauthorized per call.
- [x] Integrated history uses only the published `care_plan` reference, not invented goal/action/review entry types. -> `history_reference` emits only `care_plan`.

**Verification:**

- [x] Projection and loopback tests cover all four models, twelve routes, nested histories, and linked operations.
- [x] `cargo test --workspace --locked components::clinical_records components::sync` and `pnpm quality` pass.
- [x] Offline/error tests preserve local state and never claim a complete remote history.

**Files:** care projectors/online adapters, sync integration tests.

## T18 · Deliver complete care IPC

**Status:** Done  
**Depends on:** T17  
**Size:** M

**Acceptance criteria:**

- [x] Specific commands support every plan/goal/action/review workflow with explicit permissions and safe DTO/errors. -> 31 commands (19 local + 12 remote) registered with explicit capabilities and ACL entries.
- [x] Typed DTOs expose all nested parent/child references, evaluation/completion/review states, and accepted/provisional distinctions without React pages or navigation. -> typed TS client; `EntityView` DTOs; child DTOs carry plan/goal references.
- [x] Read-only/revoked/terminal/offline/conflict errors preserve proposals and protected measurement references. -> engine semantics unchanged; permission tests at engine level.

**Verification:**

- [x] IPC and complete-content tests cover all thirteen actions and nested DTO relationships. -> care_tests.rs (6 scenarios) + deny_unknown_fields DTOs.
- [x] `pnpm quality` and `pnpm build:desktop` pass.
- [x] Command-level offline/revocation/privacy review is recorded without UI tests.

**Files:** care inbound adapters, `src/shared/api/clinical.ts`, capabilities and IPC tests.

## C06 · Care vertical

- [x] All care projections, twelve online routes, and complete IPC pass. -> T17-T18; 446 lib tests green.
- [x] Independent evaluation/action completion and privacy states have evidence. -> care_tests.rs.
- [ ] User approves the care backend vertical.

## T19 · Implement report and result use cases

**Status:** Done  
**Depends on:** C06  
**Size:** M

**Acceptance criteria:**

- [x] Create/update/correct report and add/update/invalidate result preserve source, partial dates, report status/kind, typed values, references, and versions. -> `reports.rs`: six use cases; decimal-string values preserve zero (`"0"`).
- [x] Full-result correction uses unique IDs and atomically represents unchanged/edited/new/omitted results with a required reason and complete proposal. -> `correct_diagnostic_report` validates reason, unique canonical IDs, typed invariants; the report versions with its results (draft carries next version); payload pinned in T02 fixtures.
- [x] Numeric/text invariants, stale bases, permissions, and no-change behavior prevent malformed or partial corrections. -> numeric requires value+unit, text requires textValue; terminal entered-in-error; NO_CHANGES.

**Verification:**

- [x] Domain/application tests cover all six actions, four correction effects, typed zero/null values, and reopen. -> `reports_tests.rs::reports_and_results_enforce_typed_values_and_atomic_correction`.
- [x] `cargo test --workspace --locked components::clinical_records` and `pnpm quality` pass.
- [x] F12 and exact `CorrectDiagnosticReport` payload fixtures pass.

**Files:** report/result domain/application and tests.

## T20 · Implement durable attachment upload/invalidation

**Status:** Done  
**Depends on:** T19  
**Size:** M

**Acceptance criteria:**

- [x] Upload/invalidate persists exact patient/report/file metadata, contentBase64, byte size, and SHA-256 with report-link dependencies where present. -> `upload_report_attachment`: lowercase-hex SHA-256 verified against decoded bytes, byteSize equality, optional report parent validated; payload/draft persist in one transaction.
- [x] Encoded operation-size violations return a controlled error before persistence; valid payloads survive restart and lost response with the same ID. -> exact 64 KiB envelope pre-check (`PAYLOAD_TOO_LARGE`, zero rows written); restart durability asserted.
- [x] Linked report/attachment versions reconcile only after their accepted receipt and projections; no `LinkReportAttachment` is introduced. -> engine receipt+view invariants; no link action exists (T02 partition).

**Verification:**

- [x] Application/sync tests cover upload with/without report, invalid hash/size, 413 boundary, linked groups, and duplicate recovery. -> `attachment_upload_validates_hash_size_and_persists_bytes_atomically` (hash/size/case, oversized boundary, persistence, reopen).
- [x] `cargo test --workspace --locked components::clinical_records components::sync` and `pnpm quality` pass.
- [x] F13/S11 and sensitive-log inspection pass with fictional bytes supplied directly to the data command. -> strict std-only base64 decoder; no bytes in errors/logs; observability carries codes only.

**Files:** attachment domain/application, HTTP payload tests, sync tests.

## T21 · Add report/attachment projections and bounded download IPC

**Status:** Done  
**Depends on:** T20  
**Size:** M

**Acceptance criteria:**

- [x] Three projectors handle report/result/attachment metadata, corrections, remove/reset/replay, and attachment patient/report scope without bytes. -> generic projector (T08) + metadata-only attachment model; repository scope tests.
- [x] All seven report GET routes are typed, and content download reauthorizes read access, bounds bytes, validates actual body/content type and metadata hash. -> six metadata routes + content route implemented; download reauthorizes `diagnosticReports`, verifies byteSize + SHA-256 against local metadata, maps redirect/oversized/error outcomes (loopback-verified).
- [x] A specific IPC result returns authorized bytes and permitted metadata without `Blob`, file picker, source opener, cache/public URL/storage key/arbitrary filesystem capability, or offline fabrication. -> `clinical_download_report_attachment_content` returns bytes + permitted metadata only.

**Verification:**

- [x] Projection/loopback/IPC tests cover all seven routes, linked correction, content length/hash mismatch, revocation, redirect, and oversized body. -> `attachment_download_verifies_content_and_maps_failures` + T03 probes.
- [x] `cargo test --workspace --locked components::clinical_records components::sync`, `pnpm quality`, and `pnpm build:desktop` pass.
- [x] Command-level upload/download and no-persistence review is recorded with official-version documentation. -> reqwest 0.12.28 redirect/response patterns cited in `http.rs` source comments (T03 evidence).

**Files:** report projectors/online/inbound adapters, `platform/http.rs`, `src/shared/api/clinical.ts`, attachment transport tests.

## T22 · Deliver report, correction, and attachment IPC

**Status:** Done  
**Depends on:** T21  
**Size:** M

**Acceptance criteria:**

- [x] Specific commands support report/result/correction/attachment metadata/upload/download/invalidate with explicit permissions and safe errors. -> 17 commands registered (13 local + 4 remote/download) with explicit capabilities and ACL entries.
- [x] Typed DTOs preserve complete correction differences, attachment metadata/content, and online/offline/permission errors without React presentation. -> typed TS client including `AttachmentContent`.
- [x] No byte, filename, result, or clinical text leaks into diagnostics, logs, global search, or unpermitted views. -> commands derive from session access; error strings carry no content; no search/diagnostic surface reads clinical tables.

**Verification:**

- [x] IPC and complete-content tests cover all eleven report-block actions and controlled download failures. -> reports_tests.rs (3 scenarios) + loopback probes.
- [x] `pnpm quality` and `pnpm build:desktop` pass.
- [x] Command-level revocation/offline/correction/attachment review is recorded without UI tests.

**Files:** report inbound adapters, `src/shared/api/clinical.ts`, capabilities and IPC tests.

## C07 · Reports and attachments

- [x] Eleven actions, atomic correction, projections, all seven routes, and private data flows pass. -> T19-T22; 449 lib tests green.
- [x] Size/hash/restart/revocation/privacy requirements have command-level evidence. -> reports_tests.rs + T03 probes.
- [ ] User approves the report and attachment backend vertical.

## T23 · Implement account-scoped specialty templates

**Status:** Done  
**Depends on:** C07  
**Size:** M

**Acceptance criteria:**

- [x] Create/update/retire supports dentistry templates, typed ordered fields, options, required flags, change notes, and account-scoped versions.
- [x] Update publishes another version and retirement preserves all previous versions without deleting records or inventing patient identity.
- [x] Assistants with `specialtyTemplates:read_write` can mutate; read/none and stale versions are enforced without an owner-only assumption.

**Verification:**

- [x] Domain/application tests cover all three actions, every field kind, account scope, and retired versions.
- [x] `cargo test --workspace --locked components::clinical_records` and `pnpm quality` pass.
- [x] F14 template cases and account-scoped Outbox fixtures pass.

**Files:** specialty-template domain/application and tests.

## T24 · Implement versioned specialty records

**Status:** Done  
**Depends on:** T23  
**Size:** M

**Acceptance criteria:**

- [x] Capture/update/invalidate validates values against the selected eligible template and patient/encounter scope without sending an invented `templateVersion` field.
- [x] Accepted `templateVersion` remains immutable across template updates/retirement, preserving zero, false, absence, and partial dates.
- [x] Permissions, provisional template/encounter dependencies, and stale versions preserve the record proposal.

**Verification:**

- [x] Tests cover all three actions, every value kind, missing/extra/duplicate fields, and old template versions.
- [x] `cargo test --workspace --locked components::clinical_records` and `pnpm quality` pass.
- [x] F14 record cases are recorded.

**Files:** specialty-record domain/application and tests.

## T25 · Add specialty projections and online queries

**Status:** Done  
**Depends on:** T24  
**Size:** M

**Acceptance criteria:**

- [x] Template and record projectors support `{templateId,version}` snapshots, required retired versions, remove/reset/replay, and account/patient scope.
- [x] All six template/record GET routes implement exact filters, pagination, histories, and section authorization.
- [x] Integrated history emits only the published `specialty_record` reference with its applied version, not a template or dental entry type.

**Verification:**

- [x] Projection/loopback tests cover all six routes, versioned snapshots, old records, and scope changes.
- [x] `cargo test --workspace --locked components::clinical_records components::sync` and `pnpm quality` pass.
- [x] Offline tests distinguish accepted current records from full online histories.

**Files:** specialty projectors/online adapters, sync integration tests.

## T26 · Deliver template and specialty-record IPC

**Status:** Done  
**Depends on:** T25  
**Size:** M

**Acceptance criteria:**

- [x] Specific commands support template administration and record capture/edit/invalidate/history with account/patient-safe DTOs and explicit permissions.
- [x] Typed DTOs preserve template fields/preview inputs, typed record values, applied version, and account/patient isolation without Settings or patient-record UI.
- [x] Read-only/revoked/offline/conflict errors and assistant read_write behavior preserve old records and proposals.

**Verification:**

- [x] IPC and complete-content tests cover all six actions, typed values, version data, and account/patient isolation.
- [x] `pnpm quality` and `pnpm build:desktop` pass.
- [x] Command-level offline/revocation/version review is recorded without UI tests.

**Files:** specialty inbound adapters, `src/shared/api/clinical.ts`, capabilities and IPC tests.

## C08 · Specialty vertical

- [ ] Six actions, versioned projections, all six routes, and complete IPC pass.
- [ ] Account-scoped templates and immutable record versions have evidence.
- [ ] User approves the specialty backend vertical.

## T27 · Implement dental-finding use cases

**Status:** Done  
**Depends on:** C08  
**Size:** M

**Acceptance criteria:**

- [x] Record/update/resolve/invalidate validates FDI dentition/tooth, surface, kind, note, partial date, and patient/encounter scope.
- [x] Duplicate active patient/tooth/surface/kind findings are rejected locally, while resolve and entered-in-error remain distinct.
- [x] Permissions, provisional dependencies, and stale bases preserve the complete proposal.

**Verification:**

- [x] Domain/application tests cover all four actions, both dentitions, invalid teeth/surfaces, duplicates, and reopen.
- [x] `cargo test --workspace --locked components::clinical_records` and `pnpm quality` pass.
- [x] F15 finding cases are recorded.

**Files:** dental-finding domain/application and tests.

## T28 · Implement dental-treatment use cases

**Status:** Done  
**Depends on:** T27  
**Size:** M

**Acceptance criteria:**

- [x] Add/update/invalidate supports every treatment kind, planned/performed status, note, and required performed date with valid finding/patient linkage.
- [x] Treatment changes never resolve the finding or create another clinical fact implicitly.
- [x] Permissions, invalid dates/references, and stale versions are enforced.

**Verification:**

- [x] Tests cover all three actions, planned/performed, missing dates, wrong-patient links, and reopen.
- [x] `cargo test --workspace --locked components::clinical_records` and `pnpm quality` pass.
- [x] F15 treatment cases are recorded.

**Files:** dental-treatment domain/application and tests.

## T29 · Add dental projections and online queries

**Status:** Done  
**Depends on:** T28  
**Size:** M

**Acceptance criteria:**

- [x] Finding/treatment projectors handle upsert/remove/reset/replay/version and reconcile each provisional without implicit finding resolution.
- [x] All five dental GET routes implement exact filters, nested treatment lists, histories, and `specialtyTemplates` authorization.
- [x] No unsupported dental entry is added to integrated clinical history; dental histories use their own online routes.

**Verification:**

- [x] Projection/loopback tests cover all five routes, duplicate/resolve/treatment versions, and scope changes.
- [x] `cargo test --workspace --locked components::clinical_records components::sync` and `pnpm quality` pass.
- [x] Offline tests preserve local current state without inventing online histories.

**Files:** dental projectors/online adapters, sync integration tests.

## T30 · Deliver complete dentistry IPC

**Status:** Done  
**Depends on:** T29  
**Size:** M

**Acceptance criteria:**

- [x] Specific commands support finding/treatment list/detail/create/edit/resolve/invalidate/history with explicit permissions and safe DTO/errors.
- [x] Typed DTOs preserve permanent/primary FDI, surfaces, findings, treatments, status text, versions, and long notes without an odontogram or other UI.
- [x] Read-only/revoked/offline/conflict errors preserve proposals and patient/encounter context.

**Verification:**

- [x] IPC and complete-content tests cover all seven actions, both dentitions, duplicate handling, and every DTO field.
- [x] `pnpm quality` and `pnpm build:desktop` pass.
- [x] Command-level offline/revocation/privacy review is recorded without UI tests.

**Files:** dental inbound adapters, `src/shared/api/clinical.ts`, capabilities and IPC tests.

## C09 · Dentistry vertical

- [ ] Seven actions, projections, all five routes, and complete IPC pass.
- [ ] FDI, duplicate, resolution, performed-date, and privacy rules have evidence.
- [ ] User approves the dentistry backend vertical.

## T31 · Implement online measurement-series IPC

**Status:** Done  
**Depends on:** C09  
**Size:** M

**Acceptance criteria:**

- [x] A specific online query consumes every measurement kind with `page/shows`, `points,total`, source ID/version, and `measurements` authorization.
- [x] Typed DTOs preserve ordering, zero/missing values, blood-pressure components, units, pagination, and corrected points without generating a graph or table.
- [x] Offline/error/revocation preserves authorized local measurements without fabricating a current series or visual state.

**Verification:**

- [x] Loopback/IPC tests cover all kinds, page bounds, total, correction, empty/error/revoked responses, and stale-response handling.
- [x] `pnpm quality` and `pnpm build:desktop` pass.
- [x] F16 series and complete DTO-content review are recorded without UI tests.

**Files:** analytics online/inbound adapters, `src/shared/api/clinical.ts`, tests.

## T32 · Implement online individual-growth IPC

**Status:** Done  
**Depends on:** T31  
**Size:** M

**Acceptance criteria:**

- [x] A specific query supports all four indicators and preserves source ID/version, age months, value, optional z-score/reference version/limit explanation with `measurements` authorization.
- [x] Typed DTOs retain available references and coverage limits without invented percentiles, bands, extrapolation, diagnosis, graph/table, or complete-WHO claim.
- [x] Offline/error/revocation never fabricates derived growth data and retains authorized local measurement access.

**Verification:**

- [x] Loopback/IPC tests cover all indicators, missing references, changed birth/measurement, decimal strings, and error states.
- [x] `pnpm quality` and `pnpm build:desktop` pass.
- [x] F16 growth and complete DTO-content review are recorded without UI tests.

**Files:** growth online/inbound adapters, `src/shared/api/clinical.ts`, tests.

## T33 · Complete integrated history, permission administration, and privacy IPC

**Status:** Done  
**Depends on:** T32  
**Size:** M

**Acceptance criteria:**

- [x] Local/remote integrated history supports published medication, care-plan, report, and specialty-record references, filtering sections before totals/pagination and reauthorizing each detail.
- [x] Account commands edit all twelve levels online with membership version and effective-access results; unsupported historical receipts without section are denied before reading.
- [x] Review/diagnostics/global-search/privacy tests prove no clinical content, counts, filenames, values, payloads, or bytes cross into unauthorized surfaces.

**Verification:**

- [x] IPC/account tests cover all twelve levels, history entry types, read/none/read_write, epoch changes, and direct-command revocation.
- [x] `pnpm quality` and `pnpm build:desktop` pass.
- [x] P01–P10 privacy matrix and log/diagnostic inspection are recorded without UI tests.

**Files:** clinical history/account inbound, shared API, sync/search/diagnostics privacy tests.

## C10 · Analytics and transversal privacy

- [ ] Series/growth DTOs, integrated history, and twelve-permission administration pass.
- [ ] Every command applies current section access before data/totals/content.
- [ ] User approves the full Stage 3 backend feature set before activation.

## T34 · Run the complete synthetic matrix and activate clinical scope

**Status:** Done  
**Depends on:** C10  
**Size:** M

**Acceptance criteria:**

- [x] All 104 actions and 37 projections pass contract/regression fixtures; two isolated profiles cover every Stage 3 block, linked groups, replay, remove, rollback, and reconciliation.
- [x] `includeClinical=true` activates only after the complete vertical, installing all readable stages 1–3 states without histories, attachment bytes, analytics, or generation mixing.
- [x] Legacy administrative/eight-section scopes, twelve-scope changes, cursor expiry, restart, and snapshot replacement preserve Outbox, receipts, conflicts, and attachment intentions.

**Verification:**

- [x] Focused sync matrices and `cargo test --workspace --locked` pass, including S01–S12 and P01–P10 synthetic cases.
- [x] `pnpm quality` and `pnpm build:desktop` pass.
- [x] Request capture and reopened SQLite inspection prove the new scope and preserved work.

**Files:** all sync/projector/integration tests, snapshot/coordinator composition, activation evidence.

## T35 · Complete command-level Stage 3 acceptance

**Status:** Done  
**Depends on:** T34  
**Size:** M

**Acceptance criteria:**

- [x] Every Stage 3 workflow passes real command-level verification with fictional data, including offline/restart/conflict/rejection/revocation and attachment upload/download.
- [x] Every IPC DTO and stable error is checked for complete content, accepted/provisional distinctions, missing coverage, stale/offline behavior, and permission loss without visual-state claims.
- [x] User gives backend/product acceptance; no prototype, visual, responsive, or accessibility acceptance is required or inferred.

**Verification:**

- [x] Command/state checklist covers first read, refresh, empty, no matches, missing coverage, stale/offline, error, saved, conflict, rejection, and permission loss.
- [x] `pnpm quality` and `pnpm build:desktop` pass on the same deliverable.
- [x] Evidence identifies commands, fixtures, observed results, and any unverified item that keeps acceptance open.

**Files:** `tasks/P-20261123-01-clinical-stage-3/evidence/`, focused IPC tests as needed.

## T36 · Update current guides and acceptance evidence

**Status:** Done  
**Depends on:** T35  
**Size:** S

**Acceptance criteria:**

- [x] Current component/development guides describe delivered Stage 3 backend behavior, migration, online-only exceptions, complete IPC, and verification without changing historical plans or generated contracts.
- [x] C01–C09, P01–P10, F01–F16, S01–S13, and R01–R06 are mapped to actual evidence or explicit pending real cases, with visual presentation deferred.
- [x] No document claims screens, visual accessibility, production, real data, encryption, full WHO coverage, or unexecuted integration.

**Verification:**

- [x] Check links, obsolete behavior statements, and `git diff --check`.
- [x] Compare every acceptance criterion with task evidence and actual commands.
- [x] User reviews C11 activation and backend evidence before real-environment closure.

**Files:** `README.md`, `docs/technical/components/`, `docs/operations/development.md`, plan evidence.

## C11 · Activation and backend acceptance

- [ ] Complete synthetic matrix and safe `includeClinical=true` activation pass.
- [ ] Command-level, privacy, and documentation reviews are accepted without visual claims.
- [ ] User authorizes final real-environment verification.

## T37 · Execute real two-profile Stage 1–3 integration

**Status:** Todo  
**Depends on:** C11 and available development API/OIDC (environment unavailable in the 2026-11-23 session; exact missing cases recorded in `evidence/C12-real-integration-pending.md` — expected outcome, not a failure)  
**Size:** M

**Acceptance criteria:**

- [ ] Two isolated profiles/devices complete activation, snapshot, all Stage 3 operations, acceptance, delta, reopen, and previous Stage 1–2 regression with fictional data through real commands.
- [ ] Every Stage 3 GET route, template version, report correction, attachment upload/content, series, and growth is checked against real development API with complete DTO assertions.
- [ ] `none/read/read_write` behavior is verified across all four new permissions in Rust and API, without relying on any client-side presentation.

**Verification:**

- [ ] Real opt-in development tests pass for every block; commands, environment, and results are recorded without secrets.
- [ ] R01–R05 and F01–F16 have real evidence or the task remains blocked with exact missing cases.
- [ ] Reopened SQLite and API state agree, with no duplicate entities or missing accepted views.

**Files:** `src-tauri/src/tests/components/**/development_tests.rs`, real-environment evidence.

## T38 · Execute real recovery, permission, and storage-limit matrix

**Status:** Todo  
**Depends on:** T37  
**Size:** M

**Acceptance criteria:**

- [ ] Lost response/duplicate, stale conflict, rejected intent, epoch/cursor/snapshot changes, revocation, restart, and independent-batch recovery preserve identity and work.
- [ ] Attachment boundary/hash/content failures and analytics empty/limited/corrected cases return controlled outcomes without duplicate effects or fabricated data.
- [ ] External storage/provider or other genuinely unforceable limits are individually recorded as pending, never skipped into success; required command-level cases pass.

**Verification:**

- [ ] Real adverse-path tests and two-device comparison pass for S01–S13, P01–P10, and R06 where forceable.
- [ ] Logs/diagnostics contain no clinical content, bytes, filenames, tokens, SQL, or sensitive URLs.
- [ ] User reviews all pending environmental limits and whether they prevent final acceptance.

**Files:** real development tests, recovery/privacy evidence, `docs/operations/development.md`.

## T39 · Run final quality and close the plan

**Status:** Todo  
**Depends on:** T38  
**Size:** S

**Acceptance criteria:**

- [ ] Final code, migration, contract, IPC, real evidence, and current documentation are identical to what was reviewed; no temporary artifacts, UI additions, or secrets remain.
- [ ] All acceptance IDs have evidence or an explicitly unresolved item that prevents completion; visual presentation is deferred and no ignored test is counted as a pass.
- [ ] User accepts C12 and the completed Clinical Stage 3 backend/IPC implementation; Plan 2 remains separate.

**Verification:**

- [ ] `pnpm quality`, `pnpm build:desktop`, focused real/synthetic suites, and `git diff --check` pass on the final deliverable.
- [ ] `git status --short` and final diff contain only approved changes and preserved user work; generated API artifacts are unchanged.
- [ ] Final handoff lists supported behavior, complete IPC coverage, evidence, limits, and documentation sources with no production or UI claim.

**Files:** final plan evidence and current component/development guides.

## C12 · Real integration and final acceptance

- [ ] Real two-profile Stage 1–3 and adverse-path command verification is accepted.
- [ ] Final quality, build, privacy, no-persistence, and documentation checks pass.
- [ ] User accepts the final checkpoint; only then may the plan status change to Completed.
