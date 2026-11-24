# T03 · Internal mapping matrix (frozen)

**Date:** 2026-11-23
**Status:** Frozen for C01
**Sources:** generated `openapi.json`, `public-models.schema.json`, `capabilities.json`, migration `0012` view conventions, real projection fixtures via `check()` in contract tests (T02). Nothing is inferred from PostgreSQL names or older narrative.

## 1. Stage 3 entityType → model → view → key → permission → owner

The 25 existing entity types and views from migrations `0008`–`0012` stay unchanged. The 12 new rows below take the projection total from 25 to 37.

| entityType | Response model | Local accepted view | Identity / key | Permission (read path) | Owner |
|---|---|---|---|---|---|
| `declared_medication` | `DeclaredMedicationResponse` | `clinical_declared_medication_view` | UUID `medicationId`; patient required | `declaredMedications` | clinical_records |
| `care_plan` | `CarePlanResponse` | `clinical_care_plan_view` | UUID `planId`; patient required | `carePlans` | clinical_records |
| `care_plan_goal` | `CarePlanGoalResponse` | `clinical_care_plan_goal_view` | UUID `goalId`; plan + patient required; `evaluationNote` required nullable | `carePlans` | clinical_records |
| `care_plan_action` | `CarePlanActionResponse` | `clinical_care_plan_action_view` | UUID `actionId`; plan + patient required | `carePlans` | clinical_records |
| `care_plan_review` | `CarePlanReviewResponse` | `clinical_care_plan_review_view` | UUID `reviewId`; plan + patient required | `carePlans` | clinical_records |
| `diagnostic_report` | `DiagnosticReportResponse` | `clinical_diagnostic_report_view` | UUID `reportId`; patient required | `diagnosticReports` | clinical_records |
| `diagnostic_report_result` | `DiagnosticReportResultResponse` | `clinical_diagnostic_report_result_view` | UUID `resultId`; report + patient required | `diagnosticReports` | clinical_records |
| `report_attachment` | `ReportAttachmentResponse` | `clinical_report_attachment_view` | UUID `attachmentId`; `patientId` required, `reportId` nullable; metadata only, never bytes | `diagnosticReports` | clinical_records |
| `specialty_template` | `SpecialtyTemplateResponse` | `clinical_specialty_template_view` | Account-scoped composite `{templateId, version}`; retired versions retained; no fake patient ID | `specialtyTemplates` | clinical_records |
| `specialty_record` | `SpecialtyRecordResponse` | `clinical_specialty_record_view` | UUID `recordId`; patient required; immutable applied `templateVersion` | `specialtyTemplates` | clinical_records |
| `dental_finding` | `DentalFindingResponse` | `clinical_dental_finding_view` | UUID `findingId`; patient required | `specialtyTemplates` | clinical_records |
| `dental_treatment` | `DentalTreatmentResponse` | `clinical_dental_treatment_view` | UUID `treatmentId`; finding + patient required | `specialtyTemplates` | clinical_records |

### Fixed key semantics

- All patient-owned views carry `(account_id, user_id, device_id)` scope plus the entity identity and a monotonically increasing `version`; views index patient and parent identifiers (migration `0013`, T07).
- `specialty_template` is the only account-scoped projection: local identity `(account_id, user_id, device_id, template_id, template_version)`. Scope changes force a new snapshot.
- `clinical_local` intentions: `patient_id` is nullable **only** for account-scoped template intentions (`CreateSpecialtyTemplate`, `UpdateSpecialtyTemplate`, `RetireSpecialtyTemplate`). Patient-owned actions still require a real patient ID. No sentinel UUID and no second template store.
- Decimal values arrive as strings in responses (`targetValue`, result `value`/`referenceLow`/`referenceHigh`, record `valueNumber`, series `value`, `systolicValue`/`diastolicValue`, growth `value`/`zScore`). `0` and `"0"` stay distinguishable from absent and null.
- Attachment projections hold metadata only; bytes exist only inside the exact contractual upload payload and the bounded online download path.

### Permission map (section → blocks)

| Permission | Sections / blocks |
|---|---|
| `declaredMedications` | Declared medication list/detail/history, all four medication actions |
| `carePlans` | Plans, goals, actions, reviews (routes and actions) |
| `diagnosticReports` | Reports, results, attachment metadata and content |
| `specialtyTemplates` | Templates, specialty records, dental findings/treatments |
| `measurements` | Online series and growth (online-only); local measurements remain Stage 1–2 |

## 2. Stage 3 actions → payload models (pinned by fixtures)

All 38 actions are pinned with exact fixtures in `stage3_actions_payload_models_and_online_boundary_match_fixed_bundle` (T02). Operational notes frozen here:

- Create actions use UUIDv7 entity keys with `expectedVersion=0`; edits/corrections use a positive accepted version or a chained local operation.
- `ReviewPatientDeclaredMedication`, `RetireSpecialtyTemplate`, `ResolveDentalFinding` carry empty payloads; `CompleteCarePlanAction` carries only completion fields.
- `CorrectDiagnosticReport` requires `correctionReason` plus the complete current result set; each item requires `resultId` (unique) + `analyteName` + `resultKind`.
- `UploadReportAttachment` requires exactly `patientId`, `fileName`, `contentType`, `byteSize`, lowercase `sha256`, `contentBase64`; `reportId` optional link.
- Capture/update specialty-record payloads never carry `templateVersion`; the applied version comes from the accepted template the record was captured against.

## 3. Online GET inventory (35 routes, frozen)

| Block | Count | Routes |
|---|---|---|
| Medication | 3 | list / detail / history (`recordStatus`, `reviewStatus`, `sourceType` filters; history paginates with `afterVersion`) |
| Care | 12 | plan list/detail/history; goal list/detail/history; action list/detail/history; review list/detail/history |
| Reports + attachments | 6 | report list/detail/history; report results list; attachment metadata detail; attachment content download |
| Specialty | 6 | account template list/detail/history; patient record list/detail/history |
| Dentistry | 6 | finding list/detail/history; treatments by finding; treatment detail/history |
| Analytics | 2 | `analytics/series` (`kind`, `page`, `shows`); `analytics/growth` (`indicator`) |

List pagination: `page` from 1, `shows` default 100, maximum 500 (`capabilities.json` `maxPageSize`); `{items,total}` where documented; series returns `points,total`. Series kinds: `weight`, `temperature`, `oxygen_saturation`, `heart_rate`, `blood_pressure`. Growth indicators: `weight_for_age`, `length_height_for_age`, `weight_for_length`, `bmi_for_age`.

**Plan-text note:** T21 says "seven report GET routes"; the generated OpenAPI contains exactly **six** (4 report + 2 attachment). The generated JSON is authoritative; T21 will implement six and the count is recorded here rather than editing the plan.

Online histories are never synthesized from local current state. Histories reauthorize the section on every call.

## 4. Integrated clinical-history references

The integrated local/remote history emits only the published reference types: `declared_medication`, `care_plan`, `diagnostic_report`, `specialty_record` (each carrying its source identity and version). No dental, template, goal/action/review, or attachment entry types are invented.
