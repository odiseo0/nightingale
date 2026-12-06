# P-20261206-02-clinical-documents-desktop: Implement Printable Clinical Documents and Desktop UI

**Status:** Completed (Accepted by user on 2026-12-06)
**Created:** 2026-12-06
**Updated:** 2026-12-06
**Task list:** [todo.md](todo.md)
**Contract:** Nightingale API `contractVersion=1`, model revision `api-v1.3`, cut `2026-12-06`
**Source:** `sourceHead=7ede8abf138814947ebdb6617daf830429373b1d`, `sourceSha256=00162f4f4b42e25933cd434296d773eb6fb621870231fa2585747eb3398b8bde`

## Overview

Implement the local-first desktop consumer and graphical interface for printable **Récipes (`prescription`, pharmacy copy + patient copy)** and **Órdenes de diagnóstico (`diagnostic_order`)** with space for handwritten paper signature and seal, immutable emission snapshots, private PDF download/retry/print, substitution and voiding lifecycle, patient limited access grants (one-time secret), automatic appointment linking (`CD-D05`), clinical timeline integration, and owner-controlled assistant permissions.

### User-Visible Outcome

- In `ClinicalRecordPage` (`/paciente/:patientId/clinica?section=clinicalDocuments`), authorized staff can list, filter, preview, prepare drafts offline, emit online (`REC-YYYY-NNNNNN` / `ORD-YYYY-NNNNNN`), download/print private PDFs, retry failed PDF renders, inspect version history, supersede (`Sustituir`), void (`Anular`), and manage patient limited access grants.
- In `AppointmentDetail`, staff see `"Documentos de esta cita"` and can launch `"Nuevo récipe"` or `"Nueva orden"` pre-bound to `appointmentId` (`CD-D05`) with return-to-appointment context.
- In `TeamClinicalSettingsPage` (`/configuracion/permisos-clinicos`), owners can configure `clinicalDocumentsRead` and `clinicalDocumentsDraft` (`none` | `granted`) per assistant online.

### Explicit Exclusions

- Electronic/digital signatures, timestamps, or drawn signature images.
- Electronic transmission to pharmacies or laboratory networks.
- Automatic creation of declared medications, consumption/adherence records, diagnostic reports/results, or billing charges upon emitting a document.
- Drug interaction, dosage, or clinical decision alerts.
- Patient Hub web interface or public QR verification page inside the desktop app.
- Billing, subscriptions, or operator endpoints/UI.
- Storing unencrypted PDF blobs, grant secrets, or `qr_token_hash` in SQLite, Outbox, logs, or diagnostics.

## Source of Truth

- [AGENTS.md](../../AGENTS.md) and [tasks/README.md](../README.md) (including architecture checks).
- [docs/master-plan.md](../../docs/master-plan.md) and [docs/technical-architecture.md](../../docs/technical-architecture.md).
- [docs/design-master-plan.md](../../docs/design-master-plan.md) (§7.1 Ficha normativa de superficie, §5.3 Confianza operativa, §5.4 Laws of UX).
- [DESIGN.md](../../DESIGN.md) and [DESIGN-RULES.md](../../DESIGN-RULES.md).
- [Laws of UX](../../.agents/laws-of-ux/SKILL.md) and Modern Web Guidance (`dialog`, `forms`, `validate-input-after-interaction`, `tabs`).
- [docs/specifications/desktop-api-v1.3.md](../../docs/specifications/desktop-api-v1.3.md) (§5.4.1) and imported [docs/contracts/api-v1/](../../docs/contracts/api-v1/nightingale-api.md) (`openapi.json`, `public-models.schema.json`, `accepted-operations.schema.json`, `capabilities.json`, `manifest.json`).
- Upstream API specification: `nightingale-api/docs/clinical-documents.md` and `nightingale-api/tasks/P-20261117-04-clinical-documents/`.
- Non-interference: Zero overlap with [P-20261206-01-clinical-research-alignment](../P-20261206-01-clinical-research-alignment/plan.md).

## Architecture Checks (`tasks/README.md`)

1. **Component Owner, Native Rust Use Case, Local SQLite Data, and Public Interface:**
   - `clinical_documents` (`src-tauri/src/components/clinical_documents/`): owns domain types (`PrescriptionItemInput`, `DiagnosticOrderItemInput`, document status transitions), SQLite repository (`clinical_document_accepted` and `clinical_document_local`), local-first draft use cases, online-only HTTP adapters (`emit`, `supersede`, `void`, `history`, `artifacts/{copy_kind}/download`, `artifacts/{copy_kind}/retry`, `grants`, `grants/{grant_id}/revoke`), and typed Tauri IPC commands.
   - `identity`: persists `clinical_document_permissions` (`clinicalDocumentsRead`, `clinicalDocumentsDraft`) in `identity_account_access` (`0016_identity_clinical_document_access.sql`). Never inferred from `notes`, `owner`, or `allowedActions`.
   - `account`: owns owner-only online `account_set_member_clinical_document_permissions` (`SetMemberClinicalDocumentPermissions`, returning `MemberClinicalDocumentPermissionsResponse`).
   - `sync`: projects `RemoteState::ClinicalDocument` (`entityType = "clinical_document"`) and delivers the 4 offline-capable draft actions (`CreatePrescriptionDraft`, `UpdatePrescriptionDraft`, `CreateDiagnosticOrderDraft`, `UpdateDiagnosticOrderDraft`) via Outbox.
   - `clinical_records`: renders read-only `"clinical_document"` timeline references (`ClinicalEntryType::ClinicalDocument`) jumping to `clinicalDocuments` with `selectedId`.
   - React (`src/shared/api/clinical-documents.ts` and `src/features/clinical/`): presents results without computing permissions, versions, or state transitions.

2. **Offline Path, Local Data, and Restart Persistence:**
   - Two sequential migrations: `0016_identity_clinical_document_access.sql` and `0017_clinical_documents.sql` (`clinical_document_accepted` and `clinical_document_local` scoped by `(account_id, user_id, device_id)`).
   - **Works offline:** reading synced documents (items, snapshots, artifact metadata) and creating/editing Prescription & Diagnostic Order drafts in SQLite + Outbox within an `IMMEDIATE` transaction, surviving app restarts.
   - **Requires connection (explicit honest UI messaging, never faked offline):** `EmitClinicalDocument`, `SupersedeClinicalDocument`, `VoidClinicalDocument`, `SetMemberClinicalDocumentPermissions`, `/history`, PDF `/download` & `/retry`, and Patient Grants (`/grants`, `/revoke`).
   - **PDF bytes & grant secrets:** PDF bytes remain ephemeral in-memory `Blob`/Object URL (revoked on close/switch/unmount) or explicit user-triggered save/print; never persisted in SQLite, Outbox, logs, or diagnostics. One-time grant `secret` is shown once in memory and never stored locally.

3. **Sync, Conflict, Version, and Unknown-Outcome Contract:**
   - Drafts use client UUIDv7 `entityKey`, `expectedVersion=0` on create, `>=1` on patch (`model_fields_set >= 1`). `remove`/`reset` in sync preserves local drafts (`clinical_document_local`), Outbox, and conflicts.
   - Online-only lifecycle actions (`EmitClinicalDocument`, `SupersedeClinicalDocument`, `VoidClinicalDocument`, `SetMemberClinicalDocumentPermissions`) preserve `operationId` on timeout/network loss and expose `"Comprobar resultado"` (`GET .../sync/operations/{operation_id}`) so a doctor never double-emits a second document number.

4. **Cloud Owner and Hub Boundaries:**
   - Nightingale API owns all HTTP routes, sequential numbering (`REC-YYYY-NNNNNN` / `ORD-YYYY-NNNNNN`), immutable snapshots, PDF rendering workers, QR tokens, and patient grant enforcement.
   - Patient Hub owns its separate web UI (`/v1/patient/clinical-documents*` and public QR verifier `/v1/public/clinical-documents/verify/{token}`). Desktop never exposes PostgreSQL credentials, SQL, tokens, or `qr_token_hash`.

5. **Focused Adverse & Resilience Checks:**
   - Offline draft create/edit/restart persistence; lost response during `EmitClinicalDocument` recovered via same `operationId`; PDF artifact `pending`/`failed` + `POST .../retry` without re-emitting; assistant with `clinicalDocumentsRead`/`clinicalDocumentsDraft` blocked from emit/supersede/void in Rust and UI; permission revocation hiding section and preserving rejected intentions privately.
   - Real API/OIDC/S3/production checks remain outside synthetic CI until manual development verification.

6. **Shared Files & Integration Serialization:**
   - Shared hotspots: `src-tauri/src/lib.rs`, `src-tauri/build.rs`, `src-tauri/capabilities/default.json`, `src-tauri/src/components/sync/adapters/remote_models.rs`, `src/features/clinical/ClinicalRecordPage.tsx`, `src/features/clinical/record-helpers.ts`, `src/App.css`.
   - Single sequential integration owner; no parallel edits to shared registration files.

## Surface Normative Sheet (`docs/design-master-plan.md` §7.1)

| Field | Specification |
|---|---|
| **ID & Name** | `ClinicalDocumentsSection` (inside S06/Clinical Record), contextual block in S03 (`AppointmentDetail`), permission controls in S12 (`TeamClinicalSettingsPage`). |
| **User Task** | Prepare, review, emit, print/download, supersede, void, and grant limited patient access to printable prescriptions and diagnostic orders without leaving patient or appointment context. |
| **Actors & Permissions** | Owner/Active Professional: read, draft, emit, supersede, void, PDF download/retry, grants. Assistant: gated strictly by `clinicalDocumentsRead` and `clinicalDocumentsDraft`; cannot emit, supersede, or void. |
| **Entry, Exit & Context** | Entry via Clinical Record sidebar (`?section=clinicalDocuments&selectedId=...`), Timeline (`clinical_document`), or Appointment Detail (`?section=clinicalDocuments&action=new-prescription&appointmentId=...`). Preserves selected document, active copy tab, and return-to-appointment link. |
| **Visual System (`DESIGN.md` / `DESIGN-RULES.md`)** | Light-mode-native (`#F8FAFC` canvas, `#F1F5F9` wells, `#FCFDFE` elevated cards & printable sheet, `#DCE5EE` 1px borders, `#2563EB`/`#1D4ED8`/`#1E40AF`/`#DBEAFE` blue, `#111827`/`#475569`/`#5B6778` text, `#166534`/`#DCFCE7` success). Montserrat headings (`24px`/`20px`/`16px`, 500–600); Mulish body/UI (`16px`/`12px`, `tabular-nums` for `REC-YYYY-NNNNNN`/`ORD-YYYY-NNNNNN` and dates, `max-inline-size: 60ch` for reading prose). Phosphor Regular icons only. |
| **States Covered** | Loading, empty (no documents), filter no-match, no permission (`none`), read-only (`read` / assistant), offline draft-only, online-only action unavailable offline, unknown outcome (`Comprobar resultado`), artifact `pending`/`ready`/`failed`, document `draft`/`issued`/`superseded`/`voided`. |
| **Accessibility** | Keyboard navigation, visible `2px solid #2563EB` focus rings (`2px` offset), `overscroll-behavior: contain` on `dialog:modal` and `dialog::backdrop`, post-interaction validation (`:user-invalid`), non-color status badges (icon + text + border), screen-reader live announcements (`aria-live="polite"`). |

### Laws of UX & Modern Web Guidance Mapping

- **Chunking + Proximity + Common Region (`forms`):** Draft editors use `<fieldset>`/`<legend>` groups (`8px` intra-group, `24px` inter-section) separating context links, numbered items, and general instructions.
- **Hick's Law + Cognitive Load (Progressive Disclosure):** Separate `Nuevo récipe` vs `Nueva orden` actions; prescription rows highlight required `Medicamento` and `Posología / Instrucciones de uso` while grouping optional structured fields (`Concentración`, `Forma`, `Vía`, `Frecuencia`, `Duración`, `Cantidad`, `Notas`) cleanly below.
- **Fitts's Law + Safe Friction (`dialog`):** Primary CTAs maintain `>= 40–44px` target height. Irreversible actions (`Emitir`, `Sustituir`, `Anular`, `Revocar concesión`) require `<Modal alert>` with explicit subject, number, consequences, and `autofocus` on `Cancelar`. Dirty draft editors use `closedby="none"` + `cancel` interception with a reserved-space non-shifting discard prompt.
- **Postel's Law + Working Memory (`validate-input-after-interaction`):** Preserve unsaved form data on error; surface active patient identifiers as radio buttons (`2–5` choices per Selection Control Matrix) inside `Emitir`; pre-fill replacement drafts on `Sustituir`. Validate on `blur`/`submit`, clear on `input`, sync `aria-invalid` + dynamic `aria-describedby`, guard `KeyboardEvent.isComposing` on Enter, and route focus to the first invalid field on failed submit.
- **Doherty Threshold + Peak-End Rule:** Immediate `"Borrador guardado localmente"` feedback; non-blocking progress and `operationId` recovery on emission; clear post-emission view with document number and direct PDF download/print action.
- **Jakob's Law + Von Restorff Effect (`tabs`):** Master–Detail layout matching `ClinicalDiagnosticReportsSection`. Prescription preview uses accessible `Copia farmacia` / `Copia paciente` tabs (`role="tablist"`, `aria-selected`, arrow-key roving `tabIndex` + progressive `focusgroup="tablist nomemory"`, `hidden="until-found"` + `beforematch`, and non-layout-shifting `::after` border indicator).

## Dependency Order

```text
Phase 1 (Foundation): T01 (Identity perms) ─┬─► T02 (Account perms IPC)
                                            ├─► T03 (clinical_documents domain & SQLite)
                                            └─► T04 (Sync projector, Outbox & Timeline)
                                                   └─► C01
Phase 2 (Backend & IPC): T05 (Draft cases) ──► T06 (Online lifecycle) ──► T07 (PDF & Grants) ──► T08 (IPC reg & TS client) ──► C02
Phase 3 (Core UI): T09 (Chart route & CSS) ──► T10 (Master-Detail) ──► T11 (Preview & PDF) ──► T12 (Appointment & Settings) ──► C03
Phase 4 (Editors & Lifecycle UI): T13 (Rx editor) ──► T14 (Order editor) ──► T15 (Emit/Supersede/Void) ──► T16 (Grants & History) ──► C04
```

## Task List

### Phase 1: Permissions, Sync & Local SQLite Foundation

- [x] **T01:** Persist and expose `clinicalDocumentPermissions` in `identity` (`0016_identity_clinical_document_access.sql`, `identity/api.rs`, `identity/domain.rs`, `identity/repository.rs`).
- [x] **T02:** Add owner online-only `account_set_member_clinical_document_permissions` command and TS client (`account/` + `src/shared/api/account.ts`).
- [x] **T03:** Create `clinical_documents` Rust domain models and SQLite persistence (`0017_clinical_documents.sql`, `components/clinical_documents/domain.rs`, `repository.rs`).
- [x] **T04:** Wire `RemoteState::ClinicalDocument` projection in `sync`, Outbox reconciliation for the 4 draft actions, and `"clinical_document"` timeline references in `clinical_records`.

### C01: Foundation Checkpoint
- [x] Rust migration, domain, projector, and offline persistence tests pass (`cargo test --workspace --locked`), and user approves C01.

### Phase 2: Rust Use Cases, Online Lifecycle, Artifacts, Grants & IPC

- [x] **T05:** Implement local-first draft use cases and queries (`list`, `get`, `create/update` prescription & diagnostic order drafts in `IMMEDIATE` transaction + Outbox).
- [x] **T06:** Implement online-only lifecycle use cases (`emit`, `supersede`, `void`, `check_operation_result`, `get_history`) preserving `operationId` without holding SQLite locks during HTTP.
- [x] **T07:** Implement online private PDF artifact download/retry (`download`, `retry`) and Patient Grant commands (`create`, `list`, `revoke`) with zero persistence of PDF bytes or grant secrets.
- [x] **T08:** Register specific Tauri commands and permissions (`lib.rs`, `build.rs`, `capabilities/default.json`) and create typed TS client `src/shared/api/clinical-documents.ts` with loopback tests.

### C02: Backend & IPC Checkpoint
- [x] Loopback, adverse/permission, and IPC contract tests pass (`pnpm quality`), and user approves C02.

### Phase 3: Desktop UI — Chart Section, Master–Detail, Printable Preview & Entry Points

- [x] **T09:** Add `"Documentos clínicos"` (`clinicalDocuments`) section to `ClinicalRecordPage.tsx` and `record-helpers.ts`, add `"clinical_document"` timeline deep-link, and add light-mode clinical document + `dialog:modal`/`dialog::backdrop` `overscroll-behavior: contain` styles in `App.css`.
- [x] **T10:** Build `ClinicalDocumentsSection.tsx` and `document-helpers.ts` (Master–Detail layout, `<search>` filter bar, icon+text status badges, empty/no-permission/loading/error states, superseded/voided chain banner).
- [x] **T11:** Build `ClinicalDocumentPreview.tsx` (printable `#FCFDFE` sheet, accessible `Copia farmacia` / `Copia paciente` tabs, diagnostic order exam table, `"BORRADOR — NO EMITIDO"` banner, handwritten signature footer, independent artifact `ready`/`pending`/`failed` strip with ephemeral PDF download/preview/print & retry).
- [x] **T12:** Add contextual `"Documentos de esta cita"` block in `AppointmentDetail.tsx` (`CD-D05` pre-bound `appointmentId`) and `"Documentos clínicos"` assistant permissions section in `TeamClinicalSettingsPage.tsx`.

### C03: Core UI Checkpoint
- [x] `pnpm quality`, `pnpm build:desktop`, keyboard/focus/responsive checks, and Laws of UX visual review pass, and user approves C03.

### Phase 4: Desktop UI — Draft Editors, Emission/Lifecycle Modals, History & Grants

- [x] **T13:** Build `ClinicalPrescriptionEditorModal.tsx` (`<fieldset>` chunking, repeatable medication rows with progressive disclosure, `:user-invalid` + synced `aria-invalid`/`aria-describedby`, IME-safe Enter, dirty-close `closedby="none"` confirmation).
- [x] **T14:** Build `ClinicalDiagnosticOrderEditorModal.tsx` (clinical reason, repeatable exam rows, general instructions, appointment/encounter link selectors, post-interaction validation, dirty-close protection).
- [x] **T15:** Build `ClinicalDocumentLifecycleModals.tsx` (`Emitir` modal with patient identifier radio selector & `operationId` unknown-outcome recovery, `Sustituir` pre-filled replacement flow, `Anular` `<Modal alert>` with `autofocus` on `Cancelar` and required reason).
- [x] **T16:** Build `ClinicalDocumentGrantsModal.tsx` & history panel (chronological version audit trail, patient limited grant creation with checkboxes + one-time secret reveal box & copy action, grant revocation `<Modal alert>`, honest offline messaging).

### C04: Final Integration & Closure Checkpoint
- [x] Full `pnpm quality`, `pnpm build:desktop`, offline/online/recovery/accessibility walkthrough, and `docs/technical/components/clinical-documents.md` pass; user accepts final delivery.

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Double-emission creates duplicate document numbers on network timeout | High | Preserve `operationId` in UI/Rust across retries and offer `"Comprobar resultado"` (`GET .../sync/operations/{id}`) before any new emission. |
| Assistant infers emit/void rights from `notes` or `read_write` | High | Gate UI and Rust strictly on `clinicalDocumentsRead`/`clinicalDocumentsDraft` + active professional status; API remains final authority. |
| PDF bytes or one-time grant secrets leak into SQLite or logs | High | Keep PDF bytes in ephemeral in-memory `Blob`/Object URLs (revoked on unmount/switch) and never persist grant `secret` or `qr_token_hash`. |
| Unsaved draft lost on accidental Escape or backdrop click | Medium | Use `closedby="none"` + `cancel` interception with a non-shifting reserved-space discard confirmation inside dirty editor modals. |
| Printing PDF behavior differs across OS webviews (Tauri Windows/macOS/Linux) | Medium | Resolve print mechanism (OS default PDF viewer via temp file vs. inline print iframe) via Open Question 1 before `T11`. |

## Open Questions

1. **PDF Print Mechanism (`T11`):** Resolved on 2026-12-06 — open the downloaded PDF in the OS default viewer / print dialog using an ephemeral temporary file via `tauri-plugin-opener` (never storing PDF bytes in SQLite/Outbox/logs).
2. **Approval to Proceed:** Approved by user on 2026-12-06; execution proceeding sequentially starting with `T01` up to `C01`.
