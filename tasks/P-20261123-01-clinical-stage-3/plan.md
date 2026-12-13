# P-20261123-01-clinical-stage-3: Implement the Clinical Stage 3 backend and IPC

**Status:** Approved  
**Created:** 2026-11-23  
**Approved:** 2026-11-23 (user approval in session)  
**Task list:** [todo.md](todo.md)  
**Contract:** Nightingale API `contractVersion=1`, model revision `api-v1.3`, cut 2026-11-22  
**Source:** `sourceHead=6bf5dbfc8de399670d8d7b59f4569bbd4e4094db`  
**Source fingerprint:** `sourceSha256=bb2e5556d2ff61c5d9e97cfdb157fae99eab9519bca96f59904dc6fccf5fe7dc`

## 1. Objective and completion contract

Implement Clinical Stage 3 throughout the existing Nightingale backend: contract models, twelve effective clinical permissions, local-first Rust use cases, SQLite accepted views and intentions, synchronization and recovery, online histories and private attachments, individual measurement series and growth, and typed Tauri IPC/DTOs with TypeScript clients.

**This stage contains no UX/UI work.** React pages, routes, navigation, design prototypes, UI tests, visual reviews, and accessibility reviews are deferred to a later plan.

The result must preserve every existing administrative and Clinical Stage 1–2 workflow. It must support the complete selected Clinical Stage 1–3 scope against the fixed API bundle, not merely deserialize a few new responses.

The plan is complete only when:

1. All 38 Stage 3 actions and all 12 new projections have typed consumers and regression fixtures.
2. All four new permissions are enforced in Rust, sync, result recovery, and IPC, with no permission inference from roles.
3. Offline intentions survive restart, lost responses, conflicts, rejection, cursor/snapshot recovery, and permission changes without duplication or silent deletion.
4. Every Stage 3 workflow is callable through specific commands with complete typed DTOs, including attachment content and online analytics, while all visual presentation remains deferred.
5. Synthetic and real development API/OIDC matrices pass for every Stage 3 block, or the plan remains open/blocked with the exact unverified cases.
6. `pnpm quality`, `pnpm build:desktop`, focused Rust/IPC tests, and `git diff --check` pass on the final deliverable, and the user accepts the final checkpoint.

Server tests, prototype checks, ignored tests, compilation alone, and a successful `includeClinical=true` snapshot do not count as desktop integration evidence. This plan does not claim completion of the later visual product experience.

## 2. Current state and preserved work

- The desktop already implements administration, identity/devices, Outbox/Inbox, snapshots, delta, SSE, appointments, and Clinical Stages 1–2 with eight permissions, nine clinical projections, 25 total entity types, and migration `0012`.
- The fixed API bundle contains 117 paths, 205 schemas, 104 batch actions, twelve permissions, and 37 projections.
- `P-20261116-01-api-v1-3` remains open because its real API/OIDC matrix is blocked. This plan does not reopen or rewrite it; the new real matrix must cover the previous clinical scope as regression evidence.
- `P-20261118-02-clinical-stage-3-prototype` remains independent history. This plan neither reopens it nor depends on visual acceptance, and it does not modify the prototype.
- Existing uncommitted user work and all generated contract artifacts must be preserved. No existing plan, migration, fixture, or generated JSON is rewritten to make the implementation pass.

## 3. Scope

### Included

- Contract uplift needed for complete Clinical Stage 1–3 compatibility.
- Twelve permissions and 37 projections, while preserving the previous 42 administrative and 24 clinical/permission actions and 25 projections.
- Declared medication and professional review.
- Care plans, goals, actions, and reviews.
- Diagnostic reports, structured results, corrections, and private attachments.
- Account-scoped specialty templates and patient-scoped specialty records.
- Dental findings and treatments.
- Online individual measurement series and growth.
- Local accepted views, provisional intentions, online histories, integrated clinical-history references published by the contract, review/conflict handling, and specific IPC commands.
- Complete presentation-ready DTOs and typed `src/shared/api/` clients, without React screens or navigation.
- Synthetic, loopback, command-level, and real development API/OIDC verification with fictional data.

### Explicitly excluded

- **All UX/UI work:** React feature pages, routes, navigation, design-prototype changes, UI tests, visual/product reviews, responsive/screen-reader reviews, file-picker UI, browser `Blob` downloads, and external-source opening behavior.
- Vademecum: it has its own backend-only plan.
- S07 requests, S08 waitlist, S09 communications, S14 Patient Hub.
- WhatsApp reminders and n8n execution.
- General clinic, multi-professional organization, or multi-site management.
- Operational/population analytics and S10 dashboards; only the contracted individual series/growth queries are included.
- Prescriptions, clinical documents, diagnostic orders, PDF/QR, medication administration/adherence, automated diagnosis or recommendations, interactions/alerts, automatic result extraction, laboratory integrations, general FHIR, subscriptions, billing, payments, and insurance.
- Clinical content in public search, Hub, messages, operational analytics, or technical diagnostics.
- Production deployment, real patient data, SQLite encryption/key custody, installers, release signing, production S3 accreditation, and claims that the complete WHO dataset is available.
- New cloud servers, web applications, PostgreSQL access, API source edits, or manual edits to the fixed contract bundle.

A contract discrepancy is not resolved locally. Stop the affected work, preserve evidence, and obtain a complete new API export and an approved plan amendment.

## 4. Sources and precedence

1. Generated artifacts in `docs/contracts/api-v1/`: OpenAPI, public models, accepted operations, capabilities, SSE, and manifest.
2. `docs/specifications/desktop-api-v1.3.md`, especially §§4–17 and acceptance IDs C01–C09, P01–P10, F01–F16, S01–S13, R01–R06.
3. `docs/master-plan.md`, `docs/srs.md`, `docs/technical-architecture.md`, and `docs/decisions/desktop-core-engine.md`.
4. Component guides for `identity`, `account`, `sync`, `clinical_records`, `patients`, and `appointments`.
5. The existing Rust implementation and typed TypeScript clients as secondary evidence.

The portable API guide and `docs-for-desktop/` contain older narrative. They do not override generated JSON. In particular, there is no `clinicalAnalytics` permission and no `LinkReportAttachment` action.

Before every code change, trace the real flow and apply `$minimal-code`. Use `$docs-first-framework-code` for non-trivial framework/library patterns and record exact installed-version documentation in the checkpoint handoff. No new dependency is planned; any genuinely necessary dependency or native plugin requires a justified plan amendment with new task IDs rather than silent expansion.

## 5. Architecture and ownership

| Owner | Responsibility | Hard boundary |
|---|---|---|
| `identity` | Effective access, twelve `ClinicalPermissions`, `ClinicalSection`, permission epoch, cached offline authorization. | No role-derived grants or local defaults for missing scopes. |
| `account` | Owner-only online `SetMemberClinicalPermissions` with all twelve fields and membership version. | Never Outbox or offline permission editing. |
| `sync` | Contract envelopes, 37 entity types, snapshots, groups, cursors, SSE, result recovery, atomic projection transactions. | No clinical rules, attachment-byte projection, or cursor advancement before commit. |
| `clinical_records` | Stage 1–3 domain, use cases, accepted views, local intentions, projectors, online queries, attachment authorization, and specific commands. | One persistence owner; no SQL from other components and no generic clinical action endpoint. |
| `patients` / `appointments` | Public administrative references needed by clinical use cases. | No clinical content and no appointment-to-encounter side effects. |
| `src/shared/api/` | Typed invocation of specific commands for a later presentation layer. | No permissions, clinical validity, version resolution, remote rule duplication, SQL, tokens, React pages, or response cache. |
| Platform HTTP | Typed JSON GETs and a bounded explicit attachment-content response path. | No SQLite lock during HTTP, no unbounded bodies, redirects, logging, or untyped generic remote wrapper. |

Use the existing `ClinicalRecords` mutation/reconciliation engine where it remains correct. Extend it for account-scoped intentions, composite template-version keys, linked report/attachment effects, and attachment payloads rather than creating a second engine.

## 6. Fixed contract inventory

### 6.1 Stage 3 actions

| Block | Actions |
|---|---|
| Declared medication | `DeclarePatientMedication`, `UpdatePatientDeclaredMedication`, `ReviewPatientDeclaredMedication`, `InvalidatePatientDeclaredMedication` |
| Care plans | `CreatePatientCarePlan`, `UpdatePatientCarePlan`, `InvalidatePatientCarePlan` |
| Goals | `AddCarePlanGoal`, `UpdateCarePlanGoal`, `EvaluateCarePlanGoal`, `InvalidateCarePlanGoal` |
| Care actions | `AddCarePlanAction`, `UpdateCarePlanAction`, `CompleteCarePlanAction`, `InvalidateCarePlanAction` |
| Care reviews | `AddCarePlanReview`, `InvalidateCarePlanReview` |
| Reports | `CreateDiagnosticReport`, `UpdateDiagnosticReport`, `CorrectDiagnosticReport` |
| Results | `AddDiagnosticReportResult`, `UpdateDiagnosticReportResult`, `InvalidateDiagnosticReportResult` |
| Attachments | `UploadReportAttachment`, `InvalidateReportAttachment` |
| Templates | `CreateSpecialtyTemplate`, `UpdateSpecialtyTemplate`, `RetireSpecialtyTemplate` |
| Specialty records | `CaptureSpecialtyRecord`, `UpdateSpecialtyRecord`, `InvalidateSpecialtyRecord` |
| Dental findings | `RecordDentalFinding`, `UpdateDentalFinding`, `ResolveDentalFinding`, `InvalidateDentalFinding` |
| Dental treatments | `AddDentalTreatment`, `UpdateDentalTreatment`, `InvalidateDentalTreatment` |

Total: **38 actions**. None is online-only in `capabilities.json`; all may create durable offline intentions with the last valid `read_write` permission. API still applies the permission and current shared rules at acceptance.

### 6.2 New accepted projections and local views

T03 freezes the exact `entityType` spelling, public key, response model, and local key mapping against generated schemas and real projection fixtures. Do not infer entity types from PostgreSQL table names.

| Response model | Local accepted view | Identity/key requirement |
|---|---|---|
| `DeclaredMedicationResponse` | `clinical_declared_medication_view` | UUID medication; patient required |
| `CarePlanResponse` | `clinical_care_plan_view` | UUID plan; patient required |
| `CarePlanGoalResponse` | `clinical_care_plan_goal_view` | UUID goal; plan and patient required; `evaluationNote` required and nullable |
| `CarePlanActionResponse` | `clinical_care_plan_action_view` | UUID action; plan and patient required |
| `CarePlanReviewResponse` | `clinical_care_plan_review_view` | UUID review; plan and patient required |
| `DiagnosticReportResponse` | `clinical_diagnostic_report_view` | UUID report; patient required |
| `DiagnosticReportResultResponse` | `clinical_diagnostic_report_result_view` | UUID result; report and patient required |
| `ReportAttachmentResponse` | `clinical_report_attachment_view` | UUID attachment; `patientId` required, `reportId` nullable; metadata only |
| `SpecialtyTemplateResponse` | `clinical_specialty_template_view` | Account-scoped; key `{templateId,version}`; retain required retired versions |
| `SpecialtyRecordResponse` | `clinical_specialty_record_view` | UUID record; patient required; immutable applied `templateVersion` |
| `DentalFindingResponse` | `clinical_dental_finding_view` | UUID finding; patient required |
| `DentalTreatmentResponse` | `clinical_dental_treatment_view` | UUID treatment; finding and patient required |

All views include account/user/device scope, accepted state, and monotonically increasing version. Patient-owned views index patient and parent identifiers. The template view does not contain a fake patient ID and uses `(account_id,user_id,device_id,template_id,template_version)` as its local identity.

### 6.3 Online GET inventory

The implementation must consume all **35 Stage 3 GET routes**, with typed parameters and responses:

| Block | Routes |
|---|---|
| Medication | List/detail/history for `declared-medications`; filters `recordStatus`, `reviewStatus`, `sourceType`; history pagination and `afterVersion` |
| Care plans | List/detail/history for plans; lists/details/histories for goals, actions, and reviews; documented plan/goal/action/status/record filters and pagination |
| Reports | List/detail/history for `diagnostic-reports`; report results list; attachment metadata detail; attachment content download |
| Specialty | Account template list/detail/history; patient specialty-record list/detail/history |
| Dentistry | Finding list/detail/history; treatments by finding; treatment detail/history |
| Analytics | `analytics/series?kind=...&page=...&shows=...`; `analytics/growth?indicator=...` |

Ordinary lists use `page` from 1, `shows=100` by default, maximum 500, and `{items,total}` where documented. Series uses the same page fields and returns `points,total`. Online histories are not synthesized from local current state.

## 7. SQLite migration and local data

Reserve **`0013_clinical_stage_three.sql`**. No other current plan reserves `0013`.

The migration must:

1. Create the twelve views above with scoped primary keys, JSON validity/version checks, and patient/parent indexes.
2. Rebuild `clinical_local` so `patient_id` is nullable **only for account-scoped template intentions**; patient-owned actions still require a real patient ID. No sentinel UUID and no second template intention store.
3. Preserve existing accepted views, Outbox, receipts, conflicts, rejected operations, clinical intentions, and other account scopes. No cascade from accepted views to intentions.
4. Add no attachment bytes, full histories, derived analytics, or vademecum content to accepted projections.
5. Roll back completely on failure and prove upgrade from schema 12, reopen, `remove`, `reset`, and snapshot replacement preserve all pending work.

`clinical_local` continues to hold the exact action, entity, base, dependencies, payload, and draft. Attachment intentions additionally retain `contentBase64`, `byteSize`, and `sha256` inside the exact contractual payload. Development uses fictional bytes only; production encryption remains a separate prerequisite.

## 8. Domain and reconciliation rules

### Common

- Create with UUIDv7 and `expectedVersion=0`; edit against a positive accepted version or a chained local operation. Maximum eight unique acyclic dependencies.
- Patch absence preserves, `null` clears only nullable fields, empty patches and unknown fields fail, and no effective difference yields `NO_CHANGES` without another intention.
- `entered-in-error` is terminal and distinct from `refuted`, plan closure/cancellation, finding resolution, or action completion.
- A provisional disappears only after an accepted receipt **and** its accepted view reaches the confirmed version. Receipt alone does not advance a cursor or prove view freshness.
- Groups commit completely with Inbox, all affected views, and cursor. Replays and older versions never regress a view; `remove/reset` never deletes intentions.
- Correcting a rejected/conflicting intention creates an explicit new intention only after review. Unknown results always recover the original ID/content.
- Clinical reviews and diagnostics expose metadata only to actors with sufficient current section access; no payloads, filenames, values, text, or bytes enter logs/general diagnostics.

### Medication

- Preserve source (`patient`, `caregiver`, `other_professional`, `document`), free-text name, optional details, and partial period precision.
- `ReviewPatientDeclaredMedication` is its own action with empty payload; it preserves source and records reviewer context.
- Declared medication never becomes prescription, consumption, adherence, interaction, or alert.

### Care

- A preventive plan may omit condition and encounter. Status is `active`, `suspended`, `closed`, or `cancelled`; closed/cancelled are terminal.
- Goals are narrative or measurable; measurable fields, measurement kind, expected result, unit, target, and due date remain distinct.
- Evaluation is independent of editing and completion. `EvaluateCarePlanGoal.note` projects as required nullable `evaluationNote`.
- An action may reference a goal in the same plan/patient. Completing it does not evaluate the goal or close the plan.
- Reviews record communicated facts only and do not create other clinical facts.

### Reports and results

- Reports preserve source, partial dates, `laboratory|imaging|pathology|other`, and `preliminary|final`.
- Numeric and text results have mutually valid typed values; numeric results require value/unit, text results require text. No default normality or extraction.
- `UpdateDiagnosticReport` edits report metadata. `CorrectDiagnosticReport` requires a non-empty reason and the **complete current result set** with unique result IDs.
- Correction retains unchanged results, versions edited results, creates explicitly new results, invalidates omitted current results, and versions report/results together. A stale base preserves the entire proposal for review.
- `LinkReportAttachment` does not exist.

### Templates and specialty records

- Only `dentistry` is published. Templates contain at least one typed field: `text`, `number`, `boolean`, or `date_partial`, with key, label, order, required flag, and options.
- Creating/updating publishes a new template version; retiring does not delete versions or records. An assistant with `specialtyTemplates:read_write` may perform these actions; ownership is not required.
- Capturing a record uses an eligible active template and values validated against that version. The payload does not invent `templateVersion`; the local draft tracks the selected accepted version and the accepted projection is authoritative.
- Editing a record never rewrites its applied `templateVersion`, migrates fields, or invents missing answers. Preserve `0`, `false`, empty-by-absence, and partial dates correctly.

### Dentistry

- Validate two-digit FDI teeth: quadrants 1–4 permanent and 5–8 primary, with only valid tooth numbers per dentition.
- Surface is null or one of `vestibular`, `palatina`, `lingual`, `mesial`, `distal`, `oclusal`, `incisal`, `cervical`.
- Findings use `healthy`, `caries`, `missing`, `filling`, `crown`, `fracture`, `other`; reject a duplicate active finding for the same patient/tooth/surface/kind locally and require API revalidation.
- Resolving and invalidating are different actions. Treatments use `cleaning`, `filling`, `crown`, `extraction`, `other`, with `planned`/`performed`; performed requires a valid date and the finding relationship.
- Completing a treatment does not resolve its finding implicitly.

## 9. Attachment engineering contract

Attachments need a dedicated implementation path; the generic JSON transport is insufficient by itself.

1. **Upload:** a specific IPC command accepts the exact contractual payload from its caller: `patientId`, `fileName`, `contentType`, `byteSize`, lowercase SHA-256, `contentBase64`, and optional `reportId`. Verification supplies fictional base64 directly; no React file picker or filesystem UI is implemented.
2. **Limits:** validate encoded operation size against the existing 64 KiB per-operation ceiling and 1 MiB batch ceiling before persistence. Do not invent a larger clinical-file limit. Return a controlled size error without writing an intention. T02/T03 records the maximum accepted fixture and 413 behavior from the fixed contract.
3. **Durability:** the complete base64 payload and hash persist in `clinical_local` and Outbox in one transaction and survive restart/lost response. Never log or expose them in diagnostics.
4. **Linking:** when `reportId` is present, the accepted group may version both attachment and report. Reconciliation must handle both projections and preserve partial failure/unknown outcomes without duplicate upload.
5. **Download:** authorize `diagnosticReports:read` immediately before the request. Determine the actual success body and content type with loopback and real API because OpenAPI leaves the 200 schema empty. Use a bounded non-JSON byte response path, verify length/hash against metadata, and never follow redirects.
6. **IPC result:** return authorized bytes and permitted metadata through a specific typed command, with no browser `Blob`, file picker, source opener, arbitrary filesystem permission, or persistent cache. Byte lifetime and presentation belong to the later UI plan.
7. **Privacy:** no public/signed URL, `storageKey`, snapshot/delta bytes, background prefetch, or offline fictitious download. Any file exported by a later UI is outside Nightingale’s deletion guarantees.

## 10. Individual online analytics

### Series

- Use `measurements` permission and the exact kind filter. Consume `points,total` and paginate with `page/shows`, maximum 500.
- Order by measured date, preserve source measurement ID/version and fixed units, and replace corrected points rather than duplicating them.
- IPC DTOs preserve zero, missing systolic/diastolic components, units, source identity, total, and empty results without generating a graph or table.

### Growth

- Support `weight_for_age`, `length_height_for_age`, `weight_for_length`, and `bmi_for_age` using `measurements` permission.
- Preserve source measurement/version, measured date, age months, value, optional `zScore`, optional `referenceVersion`, and optional `limitExplanation` exactly as returned.
- DTOs retain available references and coverage limits. Do not extrapolate, invent percentiles/bands, diagnose, or claim a complete WHO dataset.
- Both analytics queries are online-only. Failure or revocation preserves access to authorized local measurements but never fabricates current derived data or a visual state.

## 11. IPC contract

Every command is specific to a use case, uses camelCase DTOs with `deny_unknown_fields`, derives account/actor/device from Rust session state, and receives explicit Tauri permission registration. There is no generic clinical mutation, SQL, remote-envelope, or arbitrary file command.

T03 freezes the complete command/DTO map for medication, care plans/goals/actions/reviews, report correction/attachments, specialty templates/records, dental findings/treatments, series/growth, and permission administration.

IPC outputs preserve accepted/provisional/operation distinctions, required nullable fields, source/version/provenance, stable error codes, and every field needed by a later presentation layer. The TypeScript clients contain no pages, navigation, visual states, response stores, or client-only authorization.

Visual V02-style presentation, form behavior, chart/table equivalence, odontogram rendering, responsive behavior, and accessibility acceptance are not claimed by this plan.

## 12. Execution order and checkpoints

Work is sequential with one integration owner. Each checkpoint requires focused checks, `pnpm quality` when product code changed, updated task evidence, and explicit user review before the next phase. No parallel tasks are authorized by this draft.

| Checkpoint | Tasks | Outcome and gate |
|---|---|---|
| C01 · Scope and frozen contracts | T01–T03 | Fixed contract regression, exact internal mappings, attachment transport, and backend-only boundaries approved |
| C02 · Access and sync models | T04–T06 | Twelve permissions, 37 typed projections, scope/keys and recovery models pass without Stage 3 activation |
| C03 · Persistence and intentions | T07–T09 | Migration 0013, account/patient repositories, all-action intent engine and rollback tests pass |
| C04 · Medication vertical | T10–T12 | Four actions, projection/remote routes, and complete IPC pass |
| C05 · Care domain | T13–T16 | Thirteen plan/goal/action/review use cases with offline rules pass |
| C06 · Care vertical | T17–T18 | Four projections, twelve online routes, and complete care IPC pass |
| C07 · Reports and attachments | T19–T22 | Eleven actions, atomic correction, private upload/download, projections and IPC pass |
| C08 · Specialty vertical | T23–T26 | Six actions, account-scoped templates, versioned records, projections and IPC pass |
| C09 · Dentistry vertical | T27–T30 | Seven actions, FDI rules, projections/histories and complete dental IPC pass |
| C10 · Analytics and transversal privacy | T31–T33 | Series/growth DTOs, integrated history, twelve-permission administration and privacy matrices pass |
| C11 · Activation and backend acceptance | T34–T36 | Full synthetic matrix, safe `includeClinical=true`, command-level acceptance and documentation accepted |
| C12 · Real integration and final acceptance | T37–T39 | Real two-profile Stage 1–3 regression, recovery/permissions/attachments/analytics and final quality accepted |

If any checkpoint has failing checks or an unverified required scenario, it remains open. Do not mark later work as acceptance of that checkpoint.

## 13. Acceptance traceability

| Specification criteria | Covering tasks |
|---|---|
| C01–C05 contract/regression | T02, T05, T06, T34, T39 |
| C06–C09 new actions/projections/model changes | T02, T03, T05, T06, T20, T34, T39 |
| P01–P07 base permission/privacy behavior | T02, T04, T06, T09, T33–T38 |
| P08 four new sections | T04, T06, T09–T34, T37–T38 |
| P09 attachment authorization/content | T20–T22, T34–T35, T37–T38 |
| P10 analytics permission/receipt scope | T04, T31–T34, T37–T38 |
| F01–F09 previous clinical regression | T02, T34, T37–T39 |
| F10 medication | T10–T12, T34–T38 |
| F11 care | T13–T18, T34–T38 |
| F12 report correction/results | T19, T21–T22, T34–T38 |
| F13 attachments | T20–T22, T34–T38 |
| F14 template versions/records | T23–T26, T34–T38 |
| F15 dentistry | T27–T30, T34–T38 |
| F16 series/growth | T31–T32, T34–T38 |
| S01–S09 previous offline/sync behavior | T02, T06, T09, T34, T37–T39 |
| S10 twelve new projections | T05–T09, T11, T17, T21, T25, T29, T34 |
| S11 durable attachment operation | T09, T20, T34, T37–T38 |
| S12 twelve-scope invalidation | T04, T06, T33–T34, T37–T38 |
| S13 no fake online data | T11, T17, T21–T22, T25, T29, T31–T35, T37–T38 |
| R01–R04 real base/permissions/regression | T37–T39 |
| R05 real Stage 3 operations/sync/attachments | T37–T38 |
| R06 real analytics/reference/storage limits | T37–T38 |

Each task in `todo.md` has no more than three acceptance checks and identifies focused, broad, and command-level verification. Evidence is recorded in this plan folder without secrets or real patient data. Visual presentation and accessibility acceptance remain outside all traceability claims.

## 14. Test and environment requirements

Standard checks at relevant checkpoints:

```sh
cargo test --workspace --locked
pnpm quality
pnpm build:desktop
git diff --check
```

Add focused tests per block for domain, repository/migration, payload fixtures, projector/reconciliation, IPC permissions/content, and loopback synchronization. Contract fixtures verify all 104 actions and 37 projections, exact required/nullable fields, unknown-field rejection, and all five manifest hashes. No UI test or visual review belongs to this plan.

Real development verification uses existing `NIGHTINGALE_API_BASE_URL`, OIDC browser login, two isolated profiles/devices, fictional records, and no repository credentials. It covers previous Stage 1–2 regression, every Stage 3 block, `none/read/read_write`, epoch/cursor changes, duplicate/lost responses, conflicts, restart, revocation, attachment content, and analytics through real commands. Environment setup may proceed early but must never be replaced by loopback or block native domain work.

Unforceable cases (for example a real storage-provider timeout or unavailable external object storage) are recorded individually as pending, never as passes. A missing API/OIDC environment leaves C12 open.

## 15. Main files and integration hotspots

Likely areas, subject to tracing and minimal-code review:

- `src-tauri/migrations/0013_clinical_stage_three.sql` and `src-tauri/src/platform/sqlite/mod.rs`.
- `src-tauri/src/components/identity/`, `account/`, `sync/`, and `clinical_records/`.
- `src-tauri/src/components/projector.rs`, `src-tauri/src/platform/http.rs`.
- `src-tauri/src/lib.rs`, `src-tauri/build.rs`, `src-tauri/capabilities/default.json`.
- `src/shared/api/clinical.ts` and `src/shared/api/account.ts` only; no `src/features/`, `src/App.tsx`, `src/app/AppLayout.tsx`, or CSS changes.
- `src-tauri/src/tests/components/` and `src-tauri/tests/`; no `tests/ui/` additions or prototype changes.
- Current component/development guides and evidence under this plan folder.

The integration owner alone registers migrations, composite projectors, commands, permissions, and shared transport changes. Existing generated contracts, old migrations, unrelated user files, and excluded product areas are not touched.

## 16. Risks and controls

| Risk | Control |
|---|---|
| Same `api-v1.3` label hides incompatible exports | Pin source head/hash and all five file hashes; never infer compatibility from revision alone |
| Stage 3 activated before all consumers exist | Keep `includeClinical=false` until T34; require new snapshot after scope change |
| Account templates forced into patient schema | Nullable account-scope support in `clinical_local`, composite template-version key, no sentinel patient |
| Correction loses results | Complete-result correction operation and atomic group/reconciliation tests |
| Attachment duplication, oversized payload, or byte leakage | Exact size/hash validation, durable same-ID recovery, bounded download, no logs/cache/public URLs |
| Permission revocation leaks content through totals/history/reviews | Filter in Rust before totals/content, reauthorize every remote detail/download, privacy matrix at C10–C12 |
| Template update rewrites history | Composite template-version projection and immutable record `templateVersion` |
| UI work expands this backend-only stage | Specific IPC/DTO clients only; no React/routes/prototypes/UI tests/visual reviews |
| Loopback mistaken for real API integration | Separate C12 real matrix; ignored/unavailable checks remain open |
| Existing work overwritten | One integrator, sequential checkpoints, no rewrites of old plans/migrations/contracts |

## 17. Final handoff requirements

The final handoff must list actual supported actions/routes/projections, migration behavior, online-only exceptions, complete IPC/DTO coverage, real versus synthetic evidence, unforceable cases, and any remaining limitations. It explicitly defers all presentation, visual, and accessibility acceptance to a later UI plan. Update current component and development guides to match delivered behavior without rewriting the product specification or historical plans as a side effect.

Plan 2 for vademecum starts only as a separate body of work and does not share this plan’s clinical activation, migrations, attachment transport, or acceptance evidence.
