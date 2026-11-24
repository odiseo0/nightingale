# T03 · IPC command and DTO map (frozen)

**Date:** 2026-11-23
**Status:** Frozen for C01
**Conventions:** every command is specific to one use case, camelCase DTOs with `deny_unknown_fields`, account/actor/device derived from Rust session state, explicit Tauri capability `allow-<kebab>` per command, no generic clinical mutation / SQL / remote-envelope / file command. Naming follows the existing `clinical_<verb>_<noun>` convention. All list/get commands filter by current section access before totals or content.

## DTO rules (all commands)

- Accepted/provisional distinction preserved: lists return accepted rows plus provisional local intentions with their operation IDs, bases, and dependencies.
- Required nullable fields stay present (`evaluationNote`, `reportId`, `evaluatedAt`, `completedAt`, …); `0`/`false`/absence stay distinguishable; decimal values stay strings exactly as the contract returns.
- Stable error codes reuse the existing vocabulary: `AUTHENTICATION_REQUIRED`, `PERMISSION_DENIED`, `NOT_FOUND`, `VERSION_CONFLICT`, `NO_CHANGES`, `DEPENDENCY_FAILED`, `VALIDATION_ERROR`, `PAYLOAD_TOO_LARGE`, `TEMPORARY_FAILURE`, `INVALID_RESPONSE`, `SERVICE_UNAVAILABLE`, `UNKNOWN`; offline is reported as explicit coverage/staleness on reads, never as fabricated data.
- TypeScript clients live in `src/shared/api/clinical.ts` and `src/shared/api/account.ts` only: thin typed invocations, no pages, navigation, stores, client-side authorization, or caching.

## Medication (`declaredMedications`)

| Command | Kind | Notes |
|---|---|---|
| `clinical_list_declared_medications` | local list | patient + optional `recordStatus`/`reviewStatus`/`sourceType` filters |
| `clinical_get_declared_medication` | local detail | accepted + provisional |
| `clinical_declare_medication` | intention | exact `DeclarePatientMedicationPayload` |
| `clinical_update_declared_medication` | intention | patch tri-state; `NO_CHANGES` when no effective difference |
| `clinical_review_declared_medication` | intention | empty contract payload; records reviewer context |
| `clinical_invalidate_declared_medication` | intention | `entered-in-error`, terminal |
| `clinical_get_remote_declared_medication_history` | online history | paginated; reauthorizes section |

## Care plans (`carePlans`)

| Command | Kind |
|---|---|
| `clinical_list_care_plans` / `clinical_get_care_plan` | local |
| `clinical_create_care_plan` / `clinical_update_care_plan` / `clinical_invalidate_care_plan` | intention |
| `clinical_list_care_plan_goals` / `clinical_get_care_plan_goal` | local |
| `clinical_add_care_plan_goal` / `clinical_update_care_plan_goal` / `clinical_evaluate_care_plan_goal` / `clinical_invalidate_care_plan_goal` | intention |
| `clinical_list_care_plan_actions` / `clinical_get_care_plan_action` | local |
| `clinical_add_care_plan_action` / `clinical_update_care_plan_action` / `clinical_complete_care_plan_action` / `clinical_invalidate_care_plan_action` | intention |
| `clinical_list_care_plan_reviews` / `clinical_get_care_plan_review` | local |
| `clinical_add_care_plan_review` / `clinical_invalidate_care_plan_review` | intention |
| `clinical_get_remote_care_plan_history` / `clinical_get_remote_care_plan_goal_history` / `clinical_get_remote_care_plan_action_history` / `clinical_get_remote_care_plan_review_history` | online history |

Goal link rules are enforced in Rust: an action references a goal only in the same plan/patient; completing an action never evaluates the goal or closes the plan.

## Reports, results, attachments (`diagnosticReports`)

| Command | Kind | Notes |
|---|---|---|
| `clinical_list_diagnostic_reports` / `clinical_get_diagnostic_report` | local | |
| `clinical_create_diagnostic_report` / `clinical_update_diagnostic_report` / `clinical_correct_diagnostic_report` | intention | correction carries complete result set + reason |
| `clinical_list_diagnostic_report_results` | local | |
| `clinical_add_diagnostic_report_result` / `clinical_update_diagnostic_report_result` / `clinical_invalidate_diagnostic_report_result` | intention | typed numeric/text invariants |
| `clinical_get_report_attachment` | local/online metadata | metadata only |
| `clinical_upload_report_attachment` | intention | exact payload incl. `contentBase64`/`byteSize`/`sha256`; size pre-check before persistence |
| `clinical_invalidate_report_attachment` | intention | |
| `clinical_download_report_attachment_content` | online bytes | reauthorizes `diagnosticReports` read immediately before request; bounded; returns bytes + permitted metadata |
| `clinical_get_remote_diagnostic_report_history` | online history | |

There is no `LinkReportAttachment` command. Upload with `reportId` reconciles the linked report/attachment group only after receipt plus both accepted views.

## Specialty templates and records (`specialtyTemplates`)

| Command | Kind | Notes |
|---|---|---|
| `clinical_list_specialty_templates` / `clinical_get_specialty_template` | local/online | account-scoped; composite `{templateId, version}` |
| `clinical_create_specialty_template` / `clinical_update_specialty_template` / `clinical_retire_specialty_template` | intention (account-scoped) | assistant `read_write` may mutate; update publishes a new version; retire keeps history |
| `clinical_list_specialty_records` / `clinical_get_specialty_record` | local | immutable applied `templateVersion` |
| `clinical_capture_specialty_record` / `clinical_update_specialty_record` / `clinical_invalidate_specialty_record` | intention | values validated against the selected accepted template version |
| `clinical_get_remote_specialty_template_history` / `clinical_get_remote_specialty_record_history` | online history | |

## Dentistry (`specialtyTemplates`)

| Command | Kind | Notes |
|---|---|---|
| `clinical_list_dental_findings` / `clinical_get_dental_finding` | local | |
| `clinical_record_dental_finding` / `clinical_update_dental_finding` / `clinical_resolve_dental_finding` / `clinical_invalidate_dental_finding` | intention | FDI + surface + duplicate-active rules in Rust |
| `clinical_list_dental_treatments` / `clinical_get_dental_treatment` | local | treatments by finding |
| `clinical_add_dental_treatment` / `clinical_update_dental_treatment` / `clinical_invalidate_dental_treatment` | intention | performed requires valid date + finding link |
| `clinical_get_remote_dental_finding_history` / `clinical_get_remote_dental_treatment_history` | online history | |

Dental entries never appear in integrated clinical history.

## Individual online analytics (`measurements`, online-only)

| Command | Kind | Notes |
|---|---|---|
| `clinical_get_measurement_series` | online | `kind` (5 kinds), `page`/`shows` ≤ 500; returns `points` + `total`, source measurement ID/version, units, zero/missing values, BP components |
| `clinical_get_growth` | online | 4 indicators; source identity, age months, value, optional `zScore`/`referenceVersion`/`limitExplanation` |

Both fail controlled offline/revoked and never fabricate derived data; authorized local measurements remain available.

## Permission administration (`account`, owner-only, online)

| Command | Change |
|---|---|
| `account_set_member_clinical_permissions` | existing command; payload extends to all twelve levels + `membershipVersion`; effective-access result returns the new state; never enters Outbox |

## Integrated history

`clinical_get_history` (existing) extends to emit published `declared_medication`, `care_plan`, `diagnostic_report`, and `specialty_record` references with source identity/version, filtering sections before totals/pagination; each remote detail reauthorizes.

## Capability registration

Each new command gets `allow-clinical-…` in `capabilities/default.json`; attachment download capability is separate from upload; analytics commands require the session to hold `measurements` access but the server revalidates on every call.
