# T01 · Scope, evidence, and backend boundaries

**Date:** 2026-11-23
**Status:** Done
**Method:** Direct inspection of the generated contract bundle (`docs/contracts/api-v1/`), `docs/specifications/desktop-api-v1.3.md`, prior plan folders, `src-tauri/migrations/`, and the working tree. No generated artifact was edited.

## 1. Fixed API provenance

| Field | Value | Verified |
|---|---|---|
| `contractVersion` | 1 | `capabilities.json` |
| `modelRevision` | `api-v1.3` | `manifest.json`, `capabilities.json` |
| Cut date | 2026-11-22 | plan record |
| `sourceHead` | `6bf5dbfc8de399670d8d7b59f4569bbd4e4094db` | `manifest.json` |
| `sourceSha256` | `bb2e5556d2ff61c5d9e97cfdb157fae99eab9519bca96f59904dc6fccf5fe7dc` | `manifest.json` |
| Paths | 117 | `openapi.json` (counted) |
| Schemas | 205 | `public-models.schema.json` `$defs` (counted) |
| Batch actions | 104 | `capabilities.json` `operationCatalog` (counted) |
| Permissions | 12 | `ClinicalPermissions` in `public-models.schema.json` |

### Five artifact hashes (all re-verified with SHA-256 on 2026-11-23)

| File | Hash status |
|---|---|
| `accepted-operations.schema.json` | OK (`aa1fd37a…`) |
| `capabilities.json` | OK (`6fc80f62…`) |
| `openapi.json` | OK (`10dcb7ba…`) |
| `public-models.schema.json` | OK (`efa09fe6…`) |
| `sse.schema.json` | OK (`30e1d50a…`) |

## 2. Stage 3 inventory confirmation

- **38 Stage 3 actions:** all present in `capabilities.json` `operationCatalog`; **none** appears in `onlineOnlyActions` (verified by set difference). None of the 38 has an empty payload; `ReviewPatientDeclaredMedication` is an empty-payload action in spirit but is correctly absent from `emptyPayloadActions` (which lists only device/invitation actions) — its payload model will be confirmed in T02 fixtures.
- **12 permissions:** `allergies`, `antecedents`, `carePlans`, `clinicalProfile`, `conditions`, `declaredMedications`, `diagnosticReports`, `encounters`, `immunizations`, `measurements`, `notes`, `specialtyTemplates`. Stage 1–2 already uses 8; the 4 new ones are `carePlans`, `declaredMedications`, `diagnosticReports`, `specialtyTemplates`. There is **no** `clinicalAnalytics` permission (grep count = 0 in all five artifacts).
- **35 Stage 3 GET routes:** counted from `openapi.json` — 3 medication, 12 care (plans/goals/actions/reviews), 7 reports+attachments, 6 specialty (3 account template + 3 patient record), 5 dental, 2 analytics. Matches plan §6.3 exactly.
- **37 projections:** 25 existing `EntityType` values in `src-tauri/src/components/sync/remote.rs:16` (17 administrative + 8 Clinical Stage 1–2) plus the 12 new Stage 3 projections listed in plan §6.2 = 37.
- **Negations confirmed:** `LinkReportAttachment` does not exist (grep count = 0 in `capabilities.json` and `openapi.json`); `includeClinical` exists in `openapi.json` as the snapshot parameter.
- **Limits:** `maxOperationBytes=65536` (64 KiB), `maxBatchOperations=100`, `maxBodyBytes=1048576` (1 MiB), `maxPageSize=500`, `page` from 1, `shows=100` default. These bound the attachment transport design in T03.
- **Online-only actions** (11): `AcceptInvitation`, `CreateInvitation`, `RegisterAccountDevice`, `RestoreAccountDevice`, `RevokeAccountDevice`, `RevokeInvitation`, `SetAccountStatus`, `SetMembershipStatus`, `SetMemberClinicalPermissions`, `UpdateAccountDetails`, `UpdateAccountPolicy`. `SetMemberClinicalPermissions` is online-only, as the plan requires (never Outbox).

## 3. Backend/IPC-only deliverable

Confirmed against plan §3 and §11:

- Deliverable is the Rust/SQLite/sync vertical, typed IPC/DTOs, and `src/shared/api/` TypeScript clients only.
- No React pages, routes, navigation, design-prototype changes, UI tests, visual/accessibility reviews, file-picker UI, browser `Blob` downloads, or external-source opening behavior.
- No edits to generated contract artifacts, existing migrations (latest is `0012`), prior plans, or the prototype plan `P-20261118-02-clinical-stage-3-prototype`.
- Vademecum stays with its own plan `P-20261123-02-vademecum-online`; no overlap in activation, migration, or evidence.

## 4. Migration, ownership, and sequencing

- Migration `0013_clinical_stage_three.sql` reserved by this plan. No other current plan reserves it: `P-20261117-01-api-v1-3-review-fixes` explicitly reuses `0011`/`0012` without needing `0013`, and `P-20261123-02-vademecum-online` explicitly excludes `0013`. Latest existing migration is `0012_clinical_records.sql`.
- One sequential integration owner for migrations, projectors, shared transport, commands, and capabilities; no parallel tasks authorized.
- Fictional data only; real-environment work is opt-in at C12 with existing `NIGHTINGALE_API_BASE_URL` + OIDC, never with repository credentials.

## 5. Previous real-verification gaps

- `P-20261116-01-api-v1-3` remains **open**: its C09/T31 real API/OIDC matrix is blocked by an unavailable environment. This plan does not reopen it; C12 (T37–T39) must cover the previous clinical scope as regression evidence.
- `P-20261118-02-clinical-stage-3-prototype` is independent history; no dependency and no modification.

## 6. Discrepancies

None. Plan §6 counts match the generated artifacts and specification narrative exactly. Contract discrepancies found later will stop the affected work and go through the contract-update runbook, never a local edit.

## 7. Verification commands run

- SHA-256 re-hash of all five artifacts against `manifest.json` (all OK).
- Python inventory counts on `openapi.json`, `public-models.schema.json`, `capabilities.json` (results above).
- `git diff --check` → exit 0 (only LF→CRLF warnings, no whitespace errors).
- Working tree review: existing uncommitted changes (contract import, docs, `contract_tests.rs`, prototype) are preserved user work and will not be rewritten.
