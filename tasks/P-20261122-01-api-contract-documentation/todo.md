# Task list: P-20261122-01-api-contract-documentation

**Plan:** [plan.md](plan.md)  
**Plan status:** Completed  
**Created:** 2026-11-22

The user approved the plan and authorized execution on 2026-11-22. Work remains sequential with express review at each checkpoint.

## T01 · Import and validate the complete API bundle

**Status:** Done  
**Owner:** desktop contracts/documentation  
**Depends on:** Approved plan

**Inputs:** Current `nightingale-api/contracts/` export and its manifest; the existing desktop bundle for comparison.

**Contract and data impact:** Replace only the desktop's fixed consumer copy. No product data, SQLite, API source or generated-content edits.

**Acceptance criteria:**

- [x] Recheck and record the actual API HEAD, working-tree state, `sourceHead`, `sourceSha256`, revision and counts immediately before import.
- [x] Copy `openapi.json`, `public-models.schema.json`, `accepted-operations.schema.json`, `sse.schema.json`, `capabilities.json`, `manifest.json`, `nightingale-api.md` and `examples.json` byte for byte.
- [x] Verify all five generated-file hashes and local JSON references.
- [x] Verify 117 paths, 205 schemas, 104 actions, twelve clinical permissions and 37 projections, or stop and present the actual new values if the source changed.
- [x] Publish the old/new semantic delta, including vademecum, `CorrectDiagnosticReport`, goal evaluation, attachments, series and template-version keys.
- [x] No generated artifact or example is edited locally.

**Verification:**

- [x] Focused source/destination byte and SHA-256 comparison.
- [x] Structural contract and semantic-diff check.
- [x] `git diff --check` on the imported files.
- [x] Manual check that provenance distinguishes API HEAD from accepted uncommitted vademecum work.

**Execution evidence · 2026-11-22:**

- API HEAD is `6bf5dbfc8de399670d8d7b59f4569bbd4e4094db`; the source also contains the accepted, uncommitted vademecum plan and other pre-existing working-tree changes. No API published file was changed by this task.
- The API's published manifest had `sourceSha256=72e686743e48c0e25464d63389abdbba18dd0c6a620d10ea6872b7897b9b2bc6`, but `scripts.export_contracts --check` failed on `openapi.json`. A fresh official export passed when checked against its own output. After removing `x-generated`, all five published and freshly generated public documents were semantically identical; only source provenance had advanced.
- The desktop imports that fresh official output with `sourceHead=6bf5dbfc8de399670d8d7b59f4569bbd4e4094db` and `sourceSha256=bb2e5556d2ff61c5d9e97cfdb157fae99eab9519bca96f59904dc6fccf5fe7dc`. The portable guide and examples are byte-for-byte copies from the same API tree.
- Verified: 117 paths, 205 schemas, 104 actions, twelve clinical permissions, 37 sync projections, all five file hashes and all local JSON references.
- Delta from the previous desktop copy: four vademecum routes and 29 schemas added; no paths, schemas or actions removed; `CorrectDiagnosticReportPayload` changed and `CorrectDiagnosticReportResultPayload` added; `CarePlanGoalResponse`, `CarePlanGoalHistoryResponse`, `ReportAttachmentResponse` and `SeriesResponse` changed. Action names, twelve permissions and 37 projections remain stable.
- `git diff --check -- docs/contracts` passed with only existing LF/CRLF warnings. The temporary review export was removed after verification.

**Files:** `docs/contracts/api-v1/*`, `docs/contracts/examples.json`, this task list.

## C01 · Contract provenance and delta

- [x] Imported package is complete and internally consistent.
- [x] Delta and working-tree provenance are explicit.
- [x] User reviews C01 and authorizes the specification update. Standing authorization received on 2026-11-22 to accept C01 directly and continue through final verification.

## T02 · Revise the desktop API consumer specification

**Status:** Done  
**Owner:** desktop specification  
**Depends on:** C01

**Contract and data impact:** Documentation only. Define the target; do not create models, tables, routes, commands or screens.

**Acceptance criteria:**

- [x] Update the document version/date, selected cut, exact provenance and current counts; retain earlier deltas as labeled history.
- [x] Require full current results for `CorrectDiagnosticReport` and remove the obsolete statement that `results` is absent.
- [x] Document `evaluationNote`, attachment `patientId`, series `total` and pagination, template-version snapshot keys and current patch/idempotency semantics.
- [x] Add vademecum routes/models by reference, common staff access, catalog context, medical/review notices, pagination and controlled errors.
- [x] State that vademecum is online-only, has no clinical permission, patient scope, offline cache, Outbox operation or sync projection, and is separate from declared patient medication.
- [x] Record API stage 3 C12 acceptance without changing the desktop's implemented stages 1–2 status.
- [x] Preserve existing acceptance IDs; append any new vademecum criteria without renumbering.
- [x] Keep `clinicalAnalytics`, `LinkReportAttachment`, prescriptions and unimplemented Hub capabilities out of the published contract.

**Verification:**

- [x] Compare every changed rule with the generated artifacts and accepted API decisions.
- [x] Check new relative links and `git diff --check`.
- [x] Manual current-versus-target review; no implementation is inferred from documentation.

**Execution evidence:** version 0.3 pins the fresh official source hash and 117/205/104 bundle, retains the 16→18 November deltas as history and adds the normative 18→22 November table. The specification now covers complete-result report correction, evaluation notes, attachment patient scope, series totals/pagination, versioned template keys and patch fingerprints. Section 12.1 and V01–V05 define vademecum access, warnings, errors and online-only limits. C12 is recorded as accepted in API; desktop stages 1–2 and unimplemented stage 3/vademecum remain explicit. `git diff --check` passed.

**Files:** `docs/specifications/desktop-api-v1.3.md`, this task list.

## C02 · Consumer target and limits

- [x] Contract forms and online/offline boundaries match the selected export.
- [x] Vademecum ownership and future implementation limits are clear.
- [x] User authorizes general documentation alignment through the standing 2026-11-22 instruction to continue through final verification.

## T03 · Align current product and component documentation

**Status:** Done  
**Owner:** desktop product/architecture documentation  
**Depends on:** C02

**Contract and data impact:** Documentation only. No scope activation or implementation-status promotion.

**Acceptance criteria:**

- [x] Update current provenance, counts, delta and narrative warnings in `AGENTS.md`, `docs/README.md` and `docs/specifications/nightingale-api.md`.
- [x] Update the master plan, SRS, technical architecture, design master plan and core-engine ADR for the selected API cut and vademecum target.
- [x] Correct `README.md` to describe the actual administrative and clinical stages 1–2 implementation and its real verification limits.
- [x] Update clinical records, identity, account, sync and development guides without claiming stage 3/vademecum implementation or full compatibility.
- [x] Replace current-source statements and diagrams that assign a backend/API/private store to Patient Hub with the accepted API-owned server topology.
- [x] Keep historical plans and the superseded native-boundary ADR unchanged as history.
- [x] Do not automatically add subscriptions, billing, clinical documents or future Hub behavior to desktop v1.
- [x] Record the absent `patient-hub-docs/` as an existing documentation-location issue rather than recreating it in this plan.

**Verification:**

- [x] Search current sources for obsolete counts/provenance, diagnostics-only status, C12-pending statements and Hub-owned-server language; review every remaining intentional historical occurrence.
- [x] Check affected relative links and `git diff --check`.
- [x] Manually compare implementation claims with source and accepted plan evidence.

**Execution evidence:** current sources now pin 2026-11-22, 117/205/104 and the fresh source hash. The root README describes implemented administrative and stages 1–2 capabilities and their mixed real-test status. Product, design, component and operations guides distinguish unimplemented stage 3/vademecum. Master plan, technical architecture, detailed patient flows and the current three-project ADR/diagrams assign all Hub server functions and data to Nightingale API. Searches found only intentional historical occurrences or explicit references to superseded text. The missing `patient-hub-docs/` location is recorded in `docs/README.md`; no Hub documents were reconstructed. `git diff --check` passed with existing line-ending warnings.

**Files:** `AGENTS.md`, `README.md`, current documents under `docs/`, this task list.

## T04 · Add the repeatable update runbook and verify

**Status:** Done  
**Owner:** desktop contracts/operations documentation  
**Depends on:** T03

**Contract and data impact:** Add a maintenance procedure and update only fixed-contract expectations in an existing test. No product behavior changes.

**Acceptance criteria:**

- [x] `docs/contracts/README.md` identifies desktop ownership of the runbook and API ownership of the seven imported bundle files/examples.
- [x] The runbook requires an intentional API export, exact source state, complete copy, hash/reference checks, semantic diff and documentation-impact review.
- [x] The runbook requires updating the expected provenance/action-count assertions and running focused and standard checks.
- [x] `docs/README.md` and `docs/operations/development.md` link the procedure and explain that same-revision exports still require hash/delta review.
- [x] Update only `sourceHead`, `sourceSha256` and the 66-to-104 catalog expectation in `contract_tests.rs` to match the imported manifest.
- [x] No new maintenance script, dependency, watcher, product code or fixture is introduced.

**Verification:**

- [x] `cargo test --workspace --locked tests::components::sync::contract_tests` passes.
- [x] `pnpm quality` passes on the final deliverable.
- [x] Bundle byte/hash/reference/delta checks pass after all edits.
- [x] Focused links, obsolete-reference searches and `git diff --check` pass.
- [x] `git status` and final diff contain only approved plan files and preserve existing user work.
- [x] Record any unrelated failure explicitly; do not fix unrelated product issues in this plan.

**Execution evidence:**

- `docs/contracts/README.md` is now the desktop-owned runbook: intentional source, official regeneration when published provenance is stale, complete import, byte/hash/reference checks, semantic delta, documentation impact, explicit test provenance and final quality gates. No script, watcher or dependency was added.
- Only the three intended assertions changed in `contract_tests.rs`: HEAD `6bf5dbfc8de399670d8d7b59f4569bbd4e4094db`, source hash `bb2e5556d2ff61c5d9e97cfdb157fae99eab9519bca96f59904dc6fccf5fe7dc`, and 104 actions.
- Focused contract tests: **13 passed, 0 failed**.
- `pnpm quality`: TypeScript/Vite build, Rust format and Clippy passed; **421 library tests, 5 persistence tests and 1 doc-test passed**. Nine opt-in tests remained ignored and are not counted as successes.
- Semantic assertions passed for four vademecum routes, required report-correction results, `evaluationNote`, attachment `patientId`, series `total`/`page`/`shows`, and absence of `clinicalAnalytics`/`LinkReportAttachment`.
- Link checking found only the pre-existing missing `patient-hub-docs/` targets, expressly recorded in `docs/README.md`; no other changed-document target was missing.
- Obsolete-reference searches found no old provenance in living sources; remaining old values are in untouched historical/fixed material. `git diff --check` passed with existing LF/CRLF warnings. No unrelated test failure occurred.

**Files:** `docs/contracts/README.md`, `docs/README.md`, `docs/operations/development.md`, `src-tauri/src/tests/components/sync/contract_tests.rs`, this task list.

## C03 · Final review

- [x] The fixed bundle, consumer target and current documentation agree with the selected API export.
- [x] The update procedure is complete and executable by a future maintainer.
- [x] Verification evidence and remaining implementation limits are recorded.
- [x] User reviewed and accepted C03 on 2026-11-22. Plan Completed. No desktop feature implementation is authorized by this plan.
