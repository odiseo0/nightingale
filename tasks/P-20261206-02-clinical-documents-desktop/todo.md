# Task List: P-20261206-02-clinical-documents-desktop

**Plan:** [plan.md](plan.md)
**Updated:** 2026-12-06

## T01: Persist and expose clinicalDocumentPermissions in identity

**Status:** Done

**Description:** Add `clinical_document_permissions` storage and domain handling to `identity` so `GET A/access` responses are persisted and exposed to Rust components and IPC without inferring permissions from `notes` or `owner`.

**Acceptance criteria:**
- [ ] Migration `0016_identity_clinical_document_access.sql` adds `clinical_document_permissions` to `identity_account_access` with safe default `none`.
- [ ] `AccountAccessResponse` and `AccountAccess` deserialize and persist `clinicalDocumentPermissions` (`clinicalDocumentsRead`, `clinicalDocumentsDraft`: `none | granted`).
- [ ] `identity_get_status` / clinical access DTOs expose `clinicalDocumentPermissions` to React without leaking tokens.

**Verification:**
- [ ] Focused tests: `cargo test --workspace --locked tests::components::identity`
- [ ] Build or broader check: `cargo test --workspace --locked`
- [ ] Manual check: Verify existing accounts without the column migrate cleanly and default to `none` until refreshed from API.

**Dependencies:** None

**Files likely touched:**
- `src-tauri/migrations/0016_identity_clinical_document_access.sql`
- `src-tauri/src/components/identity/api.rs`
- `src-tauri/src/components/identity/domain.rs`
- `src-tauri/src/components/identity/repository.rs`
- `src-tauri/src/components/identity/application.rs`

**Estimated scope:** M

---

## T02: Add owner online-only member clinical document permissions IPC

**Status:** Done

**Description:** Add `account_set_member_clinical_document_permissions` in `account` (owner-only, online-only via `SetMemberClinicalDocumentPermissions`, returning `MemberClinicalDocumentPermissionsResponse`) and expose typed functions in `src/shared/api/account.ts`.

**Acceptance criteria:**
- [ ] Owner can submit `SetMemberClinicalDocumentPermissions` online-only (never queued in Outbox) and receive updated `MemberClinicalDocumentPermissionsResponse`.
- [ ] Non-owners and offline calls return explicit, stable errors without mutating local state.
- [ ] `src/shared/api/account.ts` exports typed `ClinicalDocumentPermissions` and `setMemberClinicalDocumentPermissions`.

**Verification:**
- [ ] Focused tests: `cargo test --workspace --locked tests::components::account`
- [ ] Build or broader check: `pnpm build`
- [ ] Manual check: Confirm `SetMemberClinicalDocumentPermissions` preserves `operationId` on unknown outcome.

**Dependencies:** T01

**Files likely touched:**
- `src-tauri/src/components/account/api.rs`
- `src-tauri/src/components/account/application.rs`
- `src-tauri/src/components/account/adapters/inbound.rs`
- `src/shared/api/account.ts`

**Estimated scope:** S

---

## T03: Create clinical_documents Rust domain and SQLite persistence

**Status:** Done

**Description:** Create the `clinical_documents` Rust component domain types (`PrescriptionItemInput`, `DiagnosticOrderItemInput`, document status/type/copy enums, validation rules) and SQLite persistence (`0017_clinical_documents.sql`) scoped by account, user, and device.

**Acceptance criteria:**
- [ ] Migration `0017_clinical_documents.sql` creates `clinical_document_accepted` and `clinical_document_local` with no PDF blob or grant secret columns.
- [ ] Domain validation enforces non-empty medication/dosage instructions on prescriptions and non-empty clinical reason/exam names on diagnostic orders.
- [ ] Repository CRUD queries isolate rows by `(account_id, user_id, device_id)` and preserve local drafts across resets.

**Verification:**
- [ ] Focused tests: `cargo test --workspace --locked tests::components::clinical_documents`
- [ ] Build or broader check: `cargo test --workspace --locked`
- [ ] Manual check: Inspect migration SQL to confirm no cascading deletes from `clinical_document_accepted` onto `clinical_document_local`.

**Dependencies:** T01

**Files likely touched:**
- `src-tauri/migrations/0017_clinical_documents.sql`
- `src-tauri/src/components/mod.rs`
- `src-tauri/src/components/clinical_documents/mod.rs`
- `src-tauri/src/components/clinical_documents/domain.rs`
- `src-tauri/src/components/clinical_documents/repository.rs`

**Estimated scope:** M

---

## T04: Wire sync projection, Outbox reconciliation, and timeline references

**Status:** Done

**Description:** Add `RemoteState::ClinicalDocument` (`entityType = "clinical_document"`) to `sync`, project accepted states into `clinical_document_accepted`, reconcile the 4 offline draft actions, and surface `"clinical_document"` references in `clinical_records` timeline queries.

**Acceptance criteria:**
- [x] `RemoteState::ClinicalDocument` deserializes `ClinicalDocumentResponse` strictly (`required_nullable` fields) and projects into `clinical_document_accepted`.
- [x] Outbox reconciles `CreatePrescriptionDraft`, `UpdatePrescriptionDraft`, `CreateDiagnosticOrderDraft`, and `UpdateDiagnosticOrderDraft` without clearing local state before acceptance.
- [x] `clinical_records` timeline includes `"clinical_document"` entries only when `clinicalDocumentsRead === "granted"`.

**Verification:**
- [x] Focused tests: `cargo test --workspace --locked tests::components::sync`
- [x] Build or broader check: `cargo test --workspace --locked`
- [x] Manual check: Verify `remove`/`reset` sync operations preserve `clinical_document_local` drafts.

**Dependencies:** T01, T03

**Files likely touched:**
- `src-tauri/src/components/sync/adapters/remote_models.rs`
- `src-tauri/src/components/sync/application/projector.rs`
- `src-tauri/src/components/clinical_records/application/history.rs`
- `src-tauri/src/tests/components/sync/contract_tests.rs`

**Estimated scope:** M

---

## C01: After T01-T04

- [x] Focused and full Rust tests pass (`cargo test --workspace --locked`)
- [x] Migrations `0016` and `0017` apply cleanly on SQLite
- [x] `RemoteState::ClinicalDocument` and Outbox reconciliation verified
- [x] User review is complete

---

## T05: Implement local-first draft use cases and queries

**Status:** Done

**Description:** Implement `clinical_documents` application use cases for listing, reading, creating, and updating prescription and diagnostic order drafts locally in `IMMEDIATE` transactions paired with Outbox operations.

**Acceptance criteria:**
- [x] `create_prescription_draft` and `create_diagnostic_order_draft` generate UUIDv7 keys, `expectedVersion = 0`, and write local + Outbox atomically.
- [x] `update_prescription_draft` and `update_diagnostic_order_draft` enforce `draft` status, non-empty patch (`model_fields_set >= 1`), and version chaining.
- [x] Queries merge `accepted` and `provisional` views per document and filter by `patientId`, `appointmentId`, `documentType`, and `status` under `clinicalDocumentsRead` gating.

**Verification:**
- [x] Focused tests: `cargo test --workspace --locked tests::components::clinical_documents`
- [x] Build or broader check: `cargo test --workspace --locked`
- [x] Manual check: Verify draft survives simulated app restart offline.

**Dependencies:** T03, T04

**Files likely touched:**
- `src-tauri/src/components/clinical_documents/application/mod.rs`
- `src-tauri/src/components/clinical_documents/application/drafts.rs`
- `src-tauri/src/components/clinical_documents/application/queries.rs`

**Estimated scope:** M

---

## T06: Implement online-only lifecycle use cases and operation recovery

**Status:** Done

**Description:** Implement online-only `emit_clinical_document`, `supersede_clinical_document`, `void_clinical_document`, `check_clinical_document_operation`, and `get_clinical_document_history` without holding SQLite locks during HTTP calls.

**Acceptance criteria:**
- [x] Online lifecycle calls refresh/check active professional authorization and never enqueue `Emit`/`Supersede`/`Void` into the offline Outbox.
- [x] Timeout or unknown-outcome errors return the preserved `operationId` so callers can invoke `check_clinical_document_operation` (`GET .../sync/operations/{id}`) without duplicating emissions.
- [x] `get_clinical_document_history` fetches `GET A/clinical-documents/{id}/history` paginated with `page`/`shows`.

**Verification:**
- [x] Focused tests: `cargo test --workspace --locked tests::components::clinical_documents`
- [x] Build or broader check: `cargo test --workspace --locked`
- [x] Manual check: Confirm assistants with only `clinicalDocumentsDraft` are rejected locally and remotely on emit/supersede/void.

**Dependencies:** T05

**Files likely touched:**
- `src-tauri/src/components/clinical_documents/adapters/online.rs`
- `src-tauri/src/components/clinical_documents/application/lifecycle.rs`

**Estimated scope:** M

---

## T07: Implement online private PDF download/retry and patient grants

**Status:** Done

**Description:** Implement online HTTP adapters and use cases for private PDF artifact download (`GET .../artifacts/{copy_kind}/download`), render retry (`POST .../artifacts/{copy_kind}/retry`), and patient limited grants (`POST .../grants`, `GET .../grants`, `POST .../grants/{grant_id}/revoke`).

**Acceptance criteria:**
- [x] `download_document_artifact` returns raw PDF bytes (`Vec<u8>`) + `contentType` strictly in memory without writing to SQLite or logs.
- [x] `retry_document_artifact` triggers `POST .../retry` without changing document version or re-emitting.
- [x] Grant creation returns `DocumentGrantIssuedResponse` (including one-time `secret`) in memory only and never persists secrets locally.

**Verification:**
- [x] Focused tests: `cargo test --workspace --locked tests::components::clinical_documents`
- [x] Build or broader check: `cargo test --workspace --locked`
- [x] Manual check: Verify `download` and `grants` reject offline execution with an explicit unavailable error.

**Dependencies:** T06

**Files likely touched:**
- `src-tauri/src/components/clinical_documents/adapters/online.rs`
- `src-tauri/src/components/clinical_documents/application/artifacts_grants.rs`

**Estimated scope:** M

---

## T08: Register Tauri IPC commands, capabilities, and TypeScript client

**Status:** Done

**Description:** Create typed inbound Tauri commands (`deny_unknown_fields`, camelCase DTOs), register them in `lib.rs`, `build.rs`, and `capabilities/default.json` (plus `account` permission commands from T02), and create `src/shared/api/clinical-documents.ts`.

**Acceptance criteria:**
- [x] All `clinical_documents_*` and `account_*_clinical_document_permissions` commands are registered in `lib.rs`, `build.rs`, and `capabilities/default.json`.
- [x] Inbound DTOs derive account, user, and device from Rust session context and reject unknown fields.
- [x] `src/shared/api/clinical-documents.ts` provides complete typed wrappers and `tsc` compiles cleanly.

**Verification:**
- [x] Focused tests: `cargo test --workspace --locked tests::components::clinical_documents`
- [x] Build or broader check: `pnpm quality`
- [x] Manual check: Confirm no generic HTTP/SQL command exists in `capabilities/default.json`.

**Dependencies:** T02, T07

**Files likely touched:**
- `src-tauri/src/components/clinical_documents/adapters/inbound.rs`
- `src-tauri/src/lib.rs`
- `src-tauri/build.rs`
- `src-tauri/capabilities/default.json`
- `src/shared/api/clinical-documents.ts`

**Estimated scope:** S

---

## C02: After T05-T08

- [x] Loopback tests for drafts, emit recovery, PDF download/retry, and grants pass
- [x] `pnpm quality` passes with zero warnings
- [x] Typed IPC boundary and zero-secret-persistence verified
- [x] User review is complete

---

## T09: Wire clinicalDocuments section in ClinicalRecordPage and base styles

**Status:** Done

**Description:** Add `"clinicalDocuments"` (`Documentos clínicos`) to `ClinicalRecordPage.tsx` and `record-helpers.ts` (gated by `clinicalDocumentsRead`), wire `"clinical_document"` timeline deep-links, and add light-mode clinical document styles plus `dialog:modal`/`dialog::backdrop` `overscroll-behavior: contain` in `App.css`.

**Acceptance criteria:**
- [x] `"Documentos clínicos"` appears under `"Atención y seguimiento"` only when `clinicalDocumentsRead === "granted"`.
- [x] Clicking a `"clinical_document"` entry in `ClinicalHistoryPanel` navigates to `section=clinicalDocuments&selectedId=...`.
- [x] `App.css` defines `dialog:modal` / `dialog::backdrop` `overscroll-behavior: contain` and `DESIGN.md`-compliant light-mode styles (`#FCFDFE` sheet, `#DCE5EE` borders, `tabular-nums`, `60ch` prose).

**Verification:**
- [x] Focused tests: `pnpm build`
- [x] Build or broader check: `pnpm quality`
- [x] Manual check: Verify `none` permission hides the section and shows an access notice if navigated directly via URL.

**Dependencies:** T08

**Files likely touched:**
- `src/features/clinical/record-helpers.ts`
- `src/features/clinical/ClinicalRecordPage.tsx`
- `src/features/clinical/ClinicalHistoryPanel.tsx`
- `src/App.css`

**Estimated scope:** M

---

## T10: Build ClinicalDocumentsSection master-detail and filters

**Status:** Done

**Description:** Build `ClinicalDocumentsSection.tsx` and `document-helpers.ts` implementing the Master–Detail layout, `<search>` filter bar (type & status chips), icon+text status badges (`draft`, `issued`, `superseded`, `voided`), superseded/voided chain banner, and empty/loading/error/no-permission states.

**Acceptance criteria:**
- [x] Master list renders document number (`tabular-nums`) or `"Borrador"`, type label (`Récipe` / `Orden`), item count, date, and non-color-only status badge.
- [x] `<search>` filter bar filters by document type and status without hiding active filter clear controls.
- [x] Superseded and voided documents display a prominent banner linking to `supersededByDocumentId` or showing `voidReason`.

**Verification:**
- [x] Focused tests: `pnpm build`
- [x] Build or broader check: `pnpm quality`
- [x] Manual check: Verify keyboard navigation across list rows and empty/filter-empty distinction.

**Dependencies:** T09

**Files likely touched:**
- `src/features/clinical/ClinicalDocumentsSection.tsx`
- `src/features/clinical/document-helpers.ts`
- `src/features/clinical/ClinicalRecordPage.tsx`

**Estimated scope:** M

---

## T11: Build ClinicalDocumentPreview and private PDF artifact strip

**Status:** Done

**Description:** Build `ClinicalDocumentPreview.tsx` rendering the `#FCFDFE` printable sheet: accessible `Copia farmacia` / `Copia paciente` tabs (`tabs` guide), diagnostic order exam table, `"BORRADOR — NO EMITIDO"` watermark/banner, handwritten signature & seal footer, and independent artifact `ready`/`pending`/`failed` strip with ephemeral PDF download/preview/print & retry.

**Acceptance criteria:**
- [x] Prescription preview switches between `Copia farmacia` and `Copia paciente` using accessible `role="tablist"`/`role="tab"`/`role="tabpanel"` with arrow keys and `::after` bottom indicator.
- [x] Drafts display `"BORRADOR — NO EMITIDO"` clearly and never show issued numbers or fake QR/PDFs.
- [x] Artifact strip handles `ready` (ephemeral Blob download/print, revoked on unmount/switch), `pending` (refresh), and `failed` (`Reintentar PDF` without re-emitting).

**Verification:**
- [x] Focused tests: `pnpm build`
- [x] Build or broader check: `pnpm quality`
- [x] Manual check: Verify Forced Colors / high-contrast tab indicator and Object URL cleanup on document switch.

**Dependencies:** T10

**Files likely touched:**
- `src/features/clinical/ClinicalDocumentPreview.tsx`
- `src/features/clinical/ClinicalDocumentsSection.tsx`
- `src/App.css`

**Estimated scope:** M

---

## T12: Add AppointmentDetail documents block and TeamClinicalSettingsPage permissions

**Status:** Done

**Description:** Add `"Documentos de esta cita"` contextual block in `AppointmentDetail.tsx` with `"Nuevo récipe"` / `"Nueva orden"` pre-binding `appointmentId` (`CD-D05`), and add `"Documentos clínicos"` assistant permissions controls in `TeamClinicalSettingsPage.tsx`.

**Acceptance criteria:**
- [x] `AppointmentDetail` lists documents linked to `appointmentId` (when `clinicalDocumentsRead === "granted"`) and opens the clinical chart editor with `appointmentId` pre-filled.
- [x] `TeamClinicalSettingsPage` lets owners view and update `clinicalDocumentsRead` and `clinicalDocumentsDraft` online-only, explicitly noting assistants cannot emit, supersede, or void.
- [x] Non-owners and users with `clinicalDocumentsRead === "none"` see no leaked document details in `AppointmentDetail`.

**Verification:**
- [x] Focused tests: `pnpm build`
- [x] Build or broader check: `pnpm quality`
- [x] Manual check: Verify `AppointmentDetail` -> `Nuevo récipe` preserves `appointmentId` and returns cleanly.

**Dependencies:** T08, T10

**Files likely touched:**
- `src/features/appointments/AppointmentDetail.tsx`
- `src/features/settings/TeamClinicalSettingsPage.tsx`
- `src/features/clinical/ClinicalRecordPage.tsx`

**Estimated scope:** S

---

## C03: After T09-T12

- [x] `pnpm quality` and `pnpm build:desktop` pass
- [x] Master–detail, accessible tabs, AppointmentDetail link, and owner permissions verified
- [x] Laws of UX & `DESIGN.md` visual review complete
- [x] User review is complete

---

## T13: Build ClinicalPrescriptionEditorModal with accessible form validation

**Status:** Done

**Description:** Build `ClinicalPrescriptionEditorModal.tsx` for creating and editing prescription drafts offline, using `<fieldset>`/`<legend>` chunking, repeatable medication rows (required `medicationName` + `dosageInstructions`, progressive disclosure for optional fields), post-interaction `:user-invalid` + synced `aria-invalid`/`aria-describedby`, IME-safe Enter, and `closedby="none"` dirty-close confirmation.

**Acceptance criteria:**
- [x] Form validates on `blur`/`submit`, clears errors on `input`, announces via single `aria-live="polite"` region, and moves focus to the first invalid field on failed submit.
- [x] Repeatable medication rows support add/remove (`type="button"`), optional `appointmentId`/`encounterId` links, and `generalInstructions`.
- [x] Dirty modal intercepts `Esc`/`Cancelar` with a non-shifting reserved-space discard confirmation and shows `"Borrador guardado localmente"` on save.

**Verification:**
- [x] Focused tests: `pnpm build`
- [x] Build or broader check: `pnpm quality`
- [x] Manual check: Test keyboard-only row addition, IME composition Enter, and dirty-close guard.

**Dependencies:** T11

**Files likely touched:**
- `src/features/clinical/ClinicalPrescriptionEditorModal.tsx`
- `src/features/clinical/ClinicalDocumentsSection.tsx`
- `src/features/clinical/document-helpers.ts`

**Estimated scope:** M

---

## T14: Build ClinicalDiagnosticOrderEditorModal

**Status:** Done

**Description:** Build `ClinicalDiagnosticOrderEditorModal.tsx` for creating and editing diagnostic order drafts offline (`clinicalReason`, repeatable `examName`/`itemNotes` rows, `generalInstructions`, optional `appointmentId`/`encounterId`), reusing the same post-interaction validation and dirty-close patterns.

**Acceptance criteria:**
- [x] Requires non-blank `clinicalReason` and at least one exam with `examName`, validating on `blur`/`submit` and routing focus on error.
- [x] Supports pre-bound `appointmentId` from `AppointmentDetail` and optional `encounterId` selection.
- [x] Dirty-close guard prevents accidental data loss without shifting buttons under the pointer.

**Verification:**
- [x] Focused tests: `pnpm build`
- [x] Build or broader check: `pnpm quality`
- [x] Manual check: Create and edit a diagnostic order draft offline, restart app, and confirm draft persists.

**Dependencies:** T13

**Files likely touched:**
- `src/features/clinical/ClinicalDiagnosticOrderEditorModal.tsx`
- `src/features/clinical/ClinicalDocumentsSection.tsx`
- `src/features/clinical/document-helpers.ts`

**Estimated scope:** M

---

## T15: Build ClinicalDocumentLifecycleModals (Emit, Supersede, Void)

**Status:** Done

**Description:** Build `ClinicalDocumentLifecycleModals.tsx` covering online `Emitir` (with patient identifier radio selector per Selection Control Matrix and `operationId` `"Comprobar resultado"` recovery), `Sustituir` (creating pre-filled replacement draft and linking `SupersedeClinicalDocument`), and `Anular` (`<Modal alert>` with `autofocus` on `Cancelar` and required reason).

**Acceptance criteria:**
- [x] `Emitir` requires connection, lets the professional pick `selectedPatientIdentifierId` via radio buttons when identifiers exist, and preserves `operationId` on timeout for `"Comprobar resultado"`.
- [x] `Sustituir` creates/links a replacement document with required reason and updates the view to `superseded`.
- [x] `Anular` uses `<Modal alert>` with `autofocus` on `Cancelar`, requires a non-empty `reason`, and clearly explains the action is terminal.

**Verification:**
- [x] Focused tests: `pnpm build`
- [x] Build or broader check: `pnpm quality`
- [x] Manual check: Verify `Emitir` is disabled/blocked offline with clear text and `Anular` focuses `Cancelar` on open.

**Dependencies:** T11, T13, T14

**Files likely touched:**
- `src/features/clinical/ClinicalDocumentLifecycleModals.tsx`
- `src/features/clinical/ClinicalDocumentsSection.tsx`
- `src/features/clinical/ClinicalDocumentPreview.tsx`

**Estimated scope:** M

---

## T16: Build ClinicalDocumentGrantsModal, history panel, and component guide

**Status:** Done

**Description:** Build `ClinicalDocumentGrantsModal.tsx` (chronological version audit trail from `/history`, patient limited grant creation with `read_document`/`download_pdf` checkboxes and one-time `secret` reveal/copy box, grant revocation `<Modal alert>`, honest offline messaging) and document the delivered component in `docs/technical/components/clinical-documents.md`.

**Acceptance criteria:**
- [x] History view lists `created`, `updated`, `issued`, `superseded`, and `voided` events with timestamps and reasons.
- [x] Grant creation displays the one-time `secret` in a dedicated copyable box warning that it will not be shown again; revocation uses `<Modal alert>`.
- [x] `docs/technical/components/clinical-documents.md` documents the delivered Rust/SQLite/IPC/React architecture and boundaries.

**Verification:**
- [x] Focused tests: `pnpm build`
- [x] Build or broader check: `pnpm quality` and `pnpm build:desktop`
- [x] Manual check: Full offline draft -> online emit -> PDF download/retry -> grant create/revoke -> supersede/void walkthrough.

**Dependencies:** T15

**Files likely touched:**
- `src/features/clinical/ClinicalDocumentGrantsModal.tsx`
- `src/features/clinical/ClinicalDocumentsSection.tsx`
- `docs/technical/components/clinical-documents.md`

**Estimated scope:** M

---

## C04: After T13-T16

- [x] `pnpm quality` and `pnpm build:desktop` pass
- [x] Full offline/online/recovery/accessibility walkthrough verified
- [x] Component guide `docs/technical/components/clinical-documents.md` updated
- [x] User review is complete
