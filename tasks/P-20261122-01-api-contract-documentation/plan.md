# P-20261122-01-api-contract-documentation: Align the desktop contract and documentation

**Status:** Completed  
**Created:** 2026-11-22  
**Approved:** 2026-11-22  
**Completed:** 2026-11-22  
**Task list:** [todo.md](todo.md)

## Context and outcome

The desktop pins the 2026-11-18 API bundle: 113 paths, 176 schemas, 104 batch actions, twelve clinical permissions and 37 sync projections. Nightingale API has since changed operation payloads and response models without changing `modelRevision=api-v1.3`. Its current working tree also contains the completed and accepted vademecum read API, exported as 117 paths and 205 schemas.

The result will be one complete, verifiable desktop contract copy and current documentation that distinguishes:

1. What the selected API export publishes.
2. What the desktop implements now.
3. What remains a target for later desktop plans.

The update will also leave a repeatable import and documentation-impact procedure so later API exports do not silently leave stale guidance.

## Selected source and provenance

Use the complete export currently in `C:/Users/Pedro/Documents/GitHub/nightingale-api/contracts/`.

At planning time its provenance is:

| Field | Value |
|---|---|
| Contract / model revision | `1` / `api-v1.3` |
| API repository HEAD | `6bf5dbfc8de399670d8d7b59f4569bbd4e4094db` |
| Manifest `sourceHead` | `6bf5dbfc8de399670d8d7b59f4569bbd4e4094db` |
| Manifest `sourceSha256` | `72e686743e48c0e25464d63389abdbba18dd0c6a620d10ea6872b7897b9b2bc6` |
| Paths / schemas / actions | 117 / 205 / 104 |
| Clinical permissions / sync projections | 12 / 37 |
| Source state | API HEAD plus accepted, uncommitted `P-20261122-01-vademecum-read-api` work |

Do not claim that the vademecum export came from a committed API release. Record the working-tree provenance exactly. Do not modify, commit or clean the API repository. Recheck the manifest and source state at execution; if they changed, import and present the new actual delta at C01 rather than mixing expected and actual values.

## Scope

### Included

- Replace `docs/contracts/api-v1/` and `docs/contracts/examples.json` as a complete byte-for-byte import from the selected API export.
- Maintain `docs/contracts/README.md` as a desktop-owned provenance index and update runbook; only the seven bundle files and `examples.json` are fixed imports.
- Update the desktop API specification, product sources, component guides and current implementation status.
- Correct current Hub ownership text and diagrams where they still describe a Hub-owned backend.
- Update only the contract-provenance and catalog-count assertions in `src-tauri/src/tests/components/sync/contract_tests.rs`.
- Add a reusable update checklist covering provenance, complete import, semantic diff, documentation impact and verification.

### Excluded

- Product changes in Rust, SQLite, IPC or React; new vademecum or stage 3 implementation.
- Changes to `includeClinical`, migrations, domain models, projectors, fixtures, prototypes or the design system.
- Changes to the API repository, `docs-for-desktop/`, historical plans or the superseded `native-desktop-cloud-boundaries.md` ADR.
- Hand edits to imported JSON, the imported portable guide or examples.
- Automatic background synchronization, cross-repo watchers, releases, commits or deployment.
- Importing subscriptions, billing, clinical documents or Hub capabilities into the desktop scope merely because API has future specifications for them.
- Reconstructing the absent `patient-hub-docs/` directory or moving Hub documentation between repositories.
- Claims of full desktop compatibility, real API/OIDC coverage, professional vademecum review, production or real-data readiness.

## Architecture and planning checks

| Topic | Decision and limit |
|---|---|
| Owner | Desktop documentation and the fixed consumer contract copy. Nightingale API remains the sole editable source of remote HTTP and sync contracts. |
| Native use cases | Unchanged. Existing Rust/SQLite administrative and clinical stages 1–2 behavior is documented, not modified. |
| Local data | No SQLite or migration changes. Stage 3 local views remain future work. Vademecum has no offline cache or sync projection in this contract. |
| Offline | Existing local behavior is unchanged. Vademecum is an authenticated online read; a future desktop plan must expose unavailable/error states without inventing offline content. |
| HTTPS sync contract | Pin revision, `sourceHead`, source hash and five file hashes. Same `modelRevision` does not establish identical content. |
| Cloud ownership | API owns vademecum, all Hub server functions and shared acceptance. The Hub owns only its web interface. No cloud code belongs to this repository. |
| Future component ownership | A vademecum implementation plan must name its Rust remote-read and React presentation owners. Do not treat the global catalog as patient medication or create an empty component now. |
| Shared prerequisites | The complete bundle and revised desktop specification must be accepted before later consumer implementation plans. No migrations or parallel tasks are required here. |
| Failure and recovery checks | Product offline behavior is untouched. Contract structure, hashes and consumed routes are checked locally. Real API/OIDC, S3, deployment and remote recovery tests remain outside this plan. |

## Required contract delta to document

The current source differs from the desktop's 2026-11-18 copy as follows:

- Add four authenticated online vademecum GET routes and 29 schemas.
- Keep 104 action names and 37 projections, but require the complete current `results` collection in `CorrectDiagnosticReport`.
- Add required `evaluationNote` to care-plan goal state/history, required `patientId` to report attachments and required `total` to series responses.
- Document series pagination, template-version snapshot keys and the accepted patch/idempotency semantics where the current narrative omits them.
- Keep twelve clinical permissions, no `clinicalAnalytics`, no `LinkReportAttachment`, and `contractVersion=1` / `modelRevision=api-v1.3`.
- Record that API stage 3 C12 was accepted on 2026-11-18; this does not implement stage 3 in the desktop.

Generated JSON prevails over stale narrative in the imported portable guide and `docs-for-desktop/`.

## Tasks and checkpoints

### T01 · Import and validate the complete bundle

Copy the seven `api-v1/` files and `examples.json` from the selected API export. Verify source/destination equality, all five manifest hashes, local JSON references, counts, twelve permissions, 37 projections and the semantic delta. Do not edit generated content.

**C01:** Review the exact provenance, integrity and contract delta before rewriting desktop guidance.

### T02 · Revise the desktop API specification

Update `docs/specifications/desktop-api-v1.3.md` with the new cut, provenance, historical delta and current rules. Add the vademecum consumer target, including access, warnings, provenance, pagination, online-only behavior and exclusions. Correct diagnostic correction, goal evaluation, attachments, series and sync details. Preserve existing acceptance IDs and append new IDs where needed.

**C02:** Review the consumer target and the explicit current-versus-future boundaries.

### T03 · Align product, architecture and component documentation

Update `AGENTS.md`, `README.md`, `docs/README.md`, the API reference, master plan, SRS, technical architecture, design master plan, core-engine ADR, development guide and affected component guides. Correct the false diagnostics-only application description, stale API checkpoint status and superseded Hub-owned-server statements in current sources. Keep implementation evidence and limitations accurate.

Update the current three-project ADR and diagram to the accepted API-owned Hub server topology. Leave historical plans and the expressly superseded ADR as history.

### T04 · Add the update runbook and verify the deliverable

Make `docs/contracts/README.md` the desktop update procedure and link it from the documentation index and development guide. Require complete import, exact provenance, semantic diff, documentation review and provenance-test updates for every future bundle.

Update the existing test's expected `sourceHead`, `sourceSha256` and action count to the imported manifest. Run structural/documentation checks, focused contract tests and `pnpm quality`; inspect the final diff and Git status.

**C03:** Review the complete documentation, runbook and verification evidence. Later desktop implementation requires separate approved plans.

## Verification

- Byte comparison of imported bundle files and examples against the selected API export.
- SHA-256 validation of all five generated files against `manifest.json`.
- Structural checks for paths, schemas, actions, permissions, projections, local references and consumed routes.
- Explicit semantic diff against the previous fixed bundle; no route, action or schema removal may be omitted from the report.
- Focused `cargo test --workspace --locked tests::components::sync::contract_tests`.
- `pnpm quality` on the final deliverable.
- Focused relative-link checks and searches for obsolete provenance/counts in current sources, excluding fixed imports and historical records.
- `git diff --check` and final `git status`; preserve all pre-existing user work and remove only residues created by this plan.

The focused provenance test is already red before this plan because it expects the older source HEAD/hash and 66 actions. Record that baseline. Do not hide it or use it as a reason to rewrite product code.

## Assumptions

- The intended target is the latest completed API working-tree export, including vademecum, not only the 20 November API commit.
- A documented manual runbook plus explicit provenance assertions is sufficient for this documentation task; no new maintenance script or service is needed.
- API narrative defects will be identified in desktop warnings but corrected only through a separate API-repository task.
- The user will review C01–C03. Plan approval alone does not accept checkpoints or authorize desktop feature implementation.
