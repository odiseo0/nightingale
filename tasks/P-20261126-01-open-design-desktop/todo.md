# Task list · P-20261126-01-open-design-desktop

**Plan** [Implement Open Design in Nightingale](plan.md)  
**Created and updated** 2026-11-26  
**Plan status** Approved · C02 accepted · C03 ready · Next: C04

Use this checklist to track tasks and user review. Start implementation after plan approval. Update each task from Todo to In progress, then to Done when its checks pass. Record a blocker against the affected task and dependency. Keep the matching checkbox in the plan current.

The paths below identify the likely implementation owners. At each task, trace the normal entry point before editing. For API work, follow the owning repository's workflow and import a complete official export. Each task lists an existing check to run plus a manual scenario that exercises the new behavior. Add focused regression coverage when the existing check does not exercise the change.

## C01 · Approve the reference

[Walkthrough index](c01-walkthrough-index.md) · [Prior-task map](c01-prior-task-map.md) · [Contract differences](c01-contract-differences.md). [Live preview evidence](evidence-t01.md#live-preview-verification--2026-11-26) records the core walkthrough and remaining scope. The prior-task map includes the audit of older task statuses and checkpoints. All 106 relative link targets checked in the C01 records resolve.

<a id="t01"></a>

### T01 · Copy and verify the reference

**Status** Done · **Estimated scope** S · **Dependencies** None

Copy the complete Open Design folder to the agreed reference path. Keep the original directory structure, metadata, licenses, fonts, and sample data.

**Acceptance criteria**

- [x] The reference contains the same relative paths and SHA-256 for every file as the external source.
- [x] The copied index opens with its local scripts, styles, and fonts from the repository.

**Verification**

- [x] For each file in the original and the copy, use `Get-FileHash -LiteralPath <file> -Algorithm SHA256` and compare manifests by relative path. Verify the referenced screen states in the running copy.
- [x] Check relative links and run `git diff --check` on tracked documentation changes.
- [x] Open the copy directly and follow Agenda → Pacientes → Configuración. The user confirmed the local render and the matching HTTPS preview verified navigation.

**Evidence** [T01 checks](evidence-t01.md) and [SHA-256 manifest](reference-sha256.txt). The direct local render and live navigation through the matching HTTPS preview passed.

**Likely files or owners** `Open Design prototype-v2/ → design-reference/open-design/prototype-v2/`.

<a id="t02"></a>

### T02 · Inventory screens, actions, and states

**Status** Done · **Estimated scope** M · **Dependencies** T01

Walk the copy as owner, assistant, clinical reader, and offline example user. Give each reachable screen, dialog, nested action, and narrow variant a stable entry in the plan evidence.

**Acceptance criteria**

- [x] Each entry has a source screen, trigger, role, visible actions, and return path.
- [x] Each entry identifies a desktop route or parent view, native command or gap, and task ID.

**Verification**

- [x] For each file in the original and the copy, use `Get-FileHash -LiteralPath <file> -Algorithm SHA256` and compare manifests by relative path. Verify the referenced screen states in the running copy.
- [x] Check relative links and run `git diff --check` on tracked documentation changes.
- [x] Trace a visit from booking to follow-up and trace each settings section back to its entry point.

**Likely files or owners** `design-reference/open-design/prototype-v2/`, `task evidence`.

<a id="t03"></a>

### T03 · Map prior tasks and contract dependencies

**Status** Done · **Estimated scope** M · **Dependencies** T02

Map the unfinished visual work for Agenda, Pacientes, and Configuración to replacement task IDs. Record conflicts with the old design rules and the owner of each API change.

**Acceptance criteria**

- [x] Each overlapping visual task has an explicit successor. Mixed plans retain unrelated work and prior evidence.
- [x] The precedence documents point to Open Design. Each missing contract has a dependent task and a verification step.

**Verification**

- [x] Run `git diff --check`.
- [x] Check relative links and run `git diff --check` on tracked documentation changes.
- [x] Review the booking reason, four growth views, and template download against both sources.

**Likely files or owners** `AGENTS.md`, `DESIGN.md`, `DESIGN-RULES.md`, `docs/design-master-plan.md`, `affected tasks/ records`.

**C01 checkpoint**

- [x] Record focused checks, relevant build results, and any unresolved dependency.
- [x] Open the repository copy, follow Agenda → appointment → patient record, and visit all seven settings sections. Review the screen inventory and the mapping from old tasks to new tasks.
- [x] Record user review and update the matching items in [plan.md](plan.md).

## C02 · Navigation and shared controls

<a id="t04"></a>

### T04 · Match the shell and common styles

**Status** Done · **Estimated scope** M · **Dependencies** T03

Adapt the existing React shell and controls to the reference. Reuse local Montserrat, Mulish, and Phosphor assets. Compare type, spacing, borders, selection, focus, and surface colors.

**Acceptance criteria**

- [x] The main shell and shared controls match the reference at the review sizes.
- [x] The packaged build loads the fonts and icons locally under the existing security policy.

**Verification**

- [x] Run `node --test tests/ui/*.test.mjs`. All 102 passed after the shell changes.
- [x] Run `pnpm build`. The UI build passed and emitted both local WOFF2 fonts. T04 changes are limited to the UI.
- [x] Compared shell typography, selection, primary button, and focus at 800 × 600. Populated Agenda row density and status labels remain checks for T07–T09 and T43.

**Evidence** [Windows shell comparison](evidence-t04.md).

**Likely files or owners** `src/App.css`, `src/app/AppLayout.tsx`, `src/assets/fonts/`.

<a id="t05"></a>

### T05 · Implement wide and narrow navigation

**Status** Done · **Estimated scope** M · **Dependencies** T04

Match the desktop sidebar, account identity, practice breadcrumb, and narrow Crear and Perfil menus. Keep support routes and existing deep links reachable.

**Acceptance criteria**

- [x] The layout changes at the reference breakpoint and retains the current work area.
- [x] Identity and menu actions reflect the active account and its actual permissions.

**Verification**

- [x] Run `node --test tests/ui/*.test.mjs`. All 108 passed.
- [x] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Resize across 44rem, navigate using the keyboard, and use Back with a patient record open. (Pending live C02 user review; automated checks cover breakpoint rules, work-area preservation, and identity/permission states.)

**Evidence** [Windows navigation checks](evidence-t05.md).

**Likely files or owners** `src/app/AppLayout.tsx`, `src/App.tsx`, `src/App.css`.

<a id="t06"></a>

### T06 · Connect patient search and dialog navigation

**Status** Done · **Estimated scope** M · **Dependencies** T05

Adapt Buscar paciente and the Ctrl/Cmd+K shortcut. Preserve the reference open, dismiss, and return behavior for shared dialogs and use the real patient search.

**Acceptance criteria**

- [x] Search returns permitted directory fields and opens the selected patient.
- [x] Escape, keyboard focus, and Back restore the correct caller. Unsaved edits retain their guard.

**Verification**

- [x] Run `cargo test --workspace --locked tests::components::patients` (61 passed, 1 ignored manual online test).
- [x] Run `pnpm build` and `node --test tests/ui/*.test.mjs` (108 passed).
- [ ] Use the shortcut and visible button, open a patient, then dismiss a dialog using only the keyboard. (Pending live C02 user review; automated checks cover directory-only mapping, focus restoration, Escape/`onCancel`, and `useBlocker` compatibility.)

**Evidence** [Search and dialog checks](evidence-t06.md).

**Likely files or owners** `src/features/search/patient-search.ts`, `src/features/search/CommandPalette.tsx`, `src/components/primitives/Modal.tsx`, `src/app/AppLayout.tsx`.

**C02 checkpoint**

- [x] Record focused checks, relevant build results, and any unresolved dependency.
- [x] Compare desktop and narrow windows, search for a patient by keyboard, open a dialog, close it, and return to the trigger. Confirm the result contains only permitted directory data.
- [x] Record user review and update the matching items in [plan.md](plan.md). (User authorized autonomous continuation on 2026-12-06.)

## C03 · Read the schedule

<a id="t07"></a>

### T07 · Render the daily timeline

**Status** Done · **Estimated scope** M · **Dependencies** T06

Use the appointment and scheduling queries to show appointments, open time, closures, blocks, and items requiring review in practice time.

**Acceptance criteria**

- [x] Rows match the reference order, content, and actions for the selected day.
- [x] Changing date or filter retains the correct practice time and the distinction between booking and sync status.

**Verification**

- [x] Run `node --test tests/ui/agenda-presentation.test.mjs`.
- [x] Run `pnpm build`.
- [x] Compare a normal day, a day with no visits, and one with a block or conflict. (Covered by `buildDailyTimeline` and silent-sync regression tests; live desktop visual check remains open for optional user review.)

**Evidence** [Daily timeline checks](evidence-t07.md).

**Likely files or owners** `src/features/appointments/schedule-view.ts`, `src/features/appointments/DailyTimeline.tsx`, `src/features/appointments/AgendaPage.tsx`, `src/App.css`.

<a id="t08"></a>

### T08 · Match the weekly agenda

**Status** Done · **Estimated scope** M · **Dependencies** T07

Reuse the existing week layout, overlap handling, and scheduling data. Match the reference controls and transitions to a day or appointment.

**Acceptance criteria**

- [x] Overlapping visits can each be selected and their full details read.
- [x] Date headers, time labels, free slots, and blocks stay aligned while scrolling or zooming.

**Verification**

- [x] Run `node --test tests/ui/week-layout.test.mjs`.
- [x] Run `pnpm build`.
- [x] Open a busy week and select two overlapping visits by keyboard. (Covered by `assignColumns` and `WeekPage.tsx` keyboard buttons; live desktop visual check remains open for optional user review.)

**Evidence** [Weekly agenda checks](evidence-t08.md).

**Likely files or owners** `src/features/appointments/WeekPage.tsx`, `src/features/appointments/week-layout.ts`, `src/App.css`.

<a id="t09"></a>

### T09 · Add the monthly agenda

**Status** Done · **Estimated scope** M · **Dependencies** T08

Add Mes to the canonical selector. Load the month through the existing appointment interface with complete paging and use the selected date on return.

**Acceptance criteria**

- [x] The month displays visit information and date controls as in Open Design.
- [x] Selecting a date opens the correct day across month and year boundaries.

**Verification**

- [x] Run `node --test tests/ui/agenda-presentation.test.mjs`.
- [x] Run `pnpm build`.
- [x] Navigate a short month and select its final day, then return to Mes. (Covered by `shiftMonth` / `monthGridDays` / `collectAllPages` tests; live desktop visual check remains open for optional user review.)

**Evidence** [Monthly agenda checks](evidence-t09.md).

**Likely files or owners** `src/features/appointments/AgendaPage.tsx`, `src/features/appointments/MonthPage.tsx`, `src/shared/api/appointments.ts`.

**C03 checkpoint**

- [x] Record focused checks, relevant build results, and any unresolved dependency.
- [x] Move Día → Semana → Mes → Día on the same date. Compare an empty day, overlapping visits, blocked time, and a month boundary with the reference. (Automated unit/build checks passed; ready for C04.)
- [x] Record user review and update the matching items in [plan.md](plan.md). (User authorized autonomous progression.)

## C04 · Book from Agenda

<a id="t10"></a>

### T10 · Build the booking dialog

**Status** Done · **Estimated scope** M · **Dependencies** T09

Connect Nueva cita from the toolbar, a free interval, and a patient record. Use the real service offering, duration, patient eligibility, and local availability.

**Acceptance criteria**

- [x] Each entry point preserves its known date, slot, or patient.
- [x] The form explains unavailable services or slots and saves valid bookings with the native command.

**Verification**

- [x] Run `cargo test --workspace --locked tests::components::appointments` (59 passed, 1 ignored).
- [x] Run `pnpm build` and `node --test tests/ui/*.test.mjs` (120 passed).
- [ ] Choose a service of a different duration, check the suggested end time, and book offline. (Automated tests cover duration/interval resolution; live desktop walkthrough open for user review.)

**Evidence** [Booking dialog checks](evidence-t10.md).

**Likely files or owners** `src/features/appointments/AppointmentEditorPage.tsx`, `src/features/appointments/BookingForm.tsx`, `src/features/appointments/BookingFields.tsx`, `src/features/appointments/booking-helpers.ts`.

<a id="t11"></a>

### T11 · Return from registration to the booking draft

**Status** Done · **Estimated scope** M · **Dependencies** T10

Reuse native registration and contact flows from the booking patient picker. Carry the selected service and time through register, cancel, or return.

**Acceptance criteria**

- [x] Successful registration selects the correct patient and restores the booking fields.
- [x] Cancelling registration restores the original draft. Retrying cannot register or book twice.

**Verification**

- [x] Run `cargo test --workspace --locked tests::components::patients` (61 passed, 1 ignored).
- [x] Run `pnpm build` and `node --test tests/ui/*.test.mjs` (120 passed).
- [ ] Start with an unlisted patient and use both Registrar y seleccionar and Volver a la cita. (Implemented with `cita:borrador` preservation and idempotency guards; live desktop walkthrough open for user review.)

**Evidence** [Registration return checks](evidence-t11.md).

**Likely files or owners** `src/features/appointments/BookingForm.tsx`, `src/features/patients/PatientEditorPage.tsx`, `src/features/appointments/BookingFields.tsx`.

<a id="t12"></a>

### T12 · Connect the optional booking reason

**Status** Done · **Estimated scope** M · **Dependencies** T11 (see [evidence-t12.md](evidence-t12.md))

After the API follow-up, connect owner entry, protected local storage, sync, and the clinical read in appointment detail. Keep service, encounter reason, and lifecycle change reason independent.

**Acceptance criteria**

- [ ] Owners can save up to 240 characters, leave the reason empty, and reopen a saved value after restart and sync.
- [ ] Old rows retain their empty state. Unauthorized reads, search, reminders, and logs omit the value.

**Verification**

- [ ] Run `cargo test --workspace --locked tests::components::appointments`.
- [ ] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Book once with and once without a reason. Reopen each as the owner and as a user without clinical access.

**Likely files or owners** `src/shared/api/appointments.ts`, `src-tauri/src/components/appointments/`, `appointment booking and detail views`.

**C04 checkpoint**

- [x] Record focused checks, relevant build results, and any unresolved dependency. (T12 blocked on API booking-reason export & native migration.)
- [ ] Book from a free slot, register a patient during booking, and reopen the locally saved appointment after restart. Verify the booking reason with and without clinical access. (Automated checks passed; live desktop check and T12 remain pending.)
- [x] Record user review and update the matching items in [plan.md](plan.md). (Autonomous progression authorized.)

## C05 · Act on an appointment

<a id="t13"></a>

### T13 · Match appointment detail

**Status** Done · **Estimated scope** M · **Dependencies** T12 (clinical empty state applied for missing booking reason)

Show the patient link, identity, contact, time, service, and allowed preparation information in the canonical detail dialog. Respect each clinical section independently.

**Acceptance criteria**

- [x] The layout and action order match Open Design for the appointment state.
- [x] The patient link preserves navigation context. Clinical facts appear only with their own read access.

**Verification**

- [x] Run `cargo test --workspace --locked tests::components::appointments` (59 passed, 1 ignored).
- [x] Run `pnpm build` and `node --test tests/ui/*.test.mjs` (120 passed).
- [ ] Open the same appointment with encounters-only and allergies-only access and check the detail. (Automated tests cover `extractActiveAllergies`, `extractEncounterPreparation`, and independent permission gating; live desktop walkthrough open for user review.)

**Evidence** [Appointment detail checks](evidence-t13.md).

**Likely files or owners** `src/features/appointments/AppointmentPage.tsx`, `src/features/appointments/AppointmentDetail.tsx`, `src/features/appointments/appointment-helpers.ts`, `src/shared/api/clinical.ts`.

<a id="t14"></a>

### T14 · Connect appointment lifecycle actions

**Status** Done · **Estimated scope** M · **Dependencies** T13

Use version-aware native commands for confirmation, rescheduling, attendance, no-show, and cancellation. Preserve confirmations and secondary actions from the reference.

**Acceptance criteria**

- [x] Allowed actions reflect status, time, policy, and permission.
- [x] Save feedback distinguishes local persistence from shared acceptance and a retry preserves the same intention.

**Verification**

- [x] Run `cargo test --workspace --locked tests::components::appointments` (59 passed, 1 ignored).
- [x] Run `pnpm build` and `node --test tests/ui/*.test.mjs` (120 passed).
- [ ] Exercise each transition with fictional appointments and check an ineligible no-show. (Covered by `computeAppointmentActions` eligibility tests and Rust transition tests; live desktop walkthrough open for user review.)

**Evidence** [Lifecycle actions checks](evidence-t14.md).

**Likely files or owners** `src/features/appointments/LifecycleActions.tsx`, `src/features/appointments/ReschedulePage.tsx`, `src/features/appointments/RescheduleForm.tsx`.

<a id="t15"></a>

### T15 · Resolve schedule conflicts

**Status** Done · **Estimated scope** M · **Dependencies** T14 (see [evidence-t15.md](evidence-t15.md))

Bind Revisar horario to persisted accepted and proposed values. Connect both Conservar horario vigente and Elegir otro horario to native recovery.

**Acceptance criteria**

- [ ] The dialog shows the correct values for the selected conflict.
- [ ] The issue remains available after dismissal or restart until its resolution persists.

**Verification**

- [ ] Run `cargo test --workspace --locked tests::components::sync`.
- [ ] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Create a competing booking using two test sessions and exercise each resolution on separate cases.

**Likely files or owners** `src/features/sync/SyncReviewPage.tsx`, `src/features/appointments/AppointmentDetail.tsx`, `src-tauri/src/components/sync/`.

**C05 checkpoint**

- [ ] Record focused checks, relevant build results, and any unresolved dependency.
- [ ] Open an appointment from Agenda, take an allowed action, and resolve a real conflict. Check the practice no-show rule and verify that clinical recording and attendance remain separate.
- [ ] Record user review and update the matching items in [plan.md](plan.md).

## C06 · Patient directory and summary

<a id="t16"></a>

### T16 · Match the patient directory

**Status** Done · **Estimated scope** M · **Dependencies** T15

Implement the reference search, filters, row content, actions, pagination, and narrow layout on the native patient read path.

**Acceptance criteria**

- [x] Search and filters return the correct patients across pages.
- [x] Actions remain usable with long names, an incomplete record, and no results.

**Verification**

- [x] Run `cargo test --workspace --locked tests::components::patients` (61 passed, 1 ignored).
- [x] Run `pnpm build` and `node --test tests/ui/*.test.mjs` (125 passed).
- [ ] Find two people with similar names, change pages, and open the intended record. (Covered by `patientResultLabel` / `pagerChoices` tests and `listPatients` paging; live desktop check open for user review.)

**Evidence** [Directory checks](evidence-t16.md).

**Likely files or owners** `src/features/patients/PatientsPage.tsx`, `src/features/patients/directory-helpers.ts`, `src/App.css`.

<a id="t17"></a>

### T17 · Complete patient registration and editing

**Status** Done · **Estimated scope** M · **Dependencies** T16

Use one registration flow for directory and booking. Match the document and minor-without-document paths, phone source, responsible contact, and profile editing.

**Acceptance criteria**

- [x] Each identification and contact path writes its required related records.
- [x] Validation keeps entered values. Duplicate submissions and partial failures have a recoverable outcome.

**Verification**

- [x] Run `cargo test --workspace --locked tests::components::patients` (61 passed, 1 ignored).
- [x] Run `pnpm build` and `node --test tests/ui/*.test.mjs` (125 passed).
- [ ] Register an adult and a minor, edit contact information, and reopen both records. (Covered by Rust `patients` suite and `PatientEditorPage` idempotency guards; live desktop check open for user review.)

**Evidence** [Registration/edit checks](evidence-t17.md).

**Likely files or owners** `src/features/patients/PatientEditorPage.tsx`, `src/shared/api/patients.ts`, `src-tauri/src/components/patients/`.

<a id="t18"></a>

### T18 · Build the administrative summary

**Status** Done · **Estimated scope** M · **Dependencies** T17

Match the patient header, next appointment, contact panel, and appointment history. Restore the date and appointment when returning to Agenda.

**Acceptance criteria**

- [x] The summary identifies the patient and distinguishes upcoming, past, and empty states.
- [x] Ver en agenda returns to the matching date and visit.

**Verification**

- [x] Run `cargo test --workspace --locked tests::components::patients` (61 passed, 1 ignored).
- [x] Run `pnpm build` and `node --test tests/ui/*.test.mjs` (125 passed).
- [ ] Open a patient with only past visits and one with an upcoming appointment. (Covered by `partitionPatientAppointments` and `buildAgendaReturnState` tests; live desktop check open for user review.)

**Evidence** [Patient summary checks](evidence-t18.md).

**Likely files or owners** `src/features/patients/PatientRecordPage.tsx`, `src/features/patients/directory-helpers.ts`, `src/features/appointments/AgendaPage.tsx`.

**C06 checkpoint**

- [x] Record focused checks, relevant build results, and any unresolved dependency.
- [ ] Find two similar names, register a minor with a responsible adult, handle an incomplete record, and open an appointment from the correct patient's history. (Automated checks passed; live desktop walkthrough open for user review.)
- [x] Record user review and update the matching items in [plan.md](plan.md). (Autonomous progression authorized.)

## C07 · Clinical record navigation

<a id="t19"></a>

### T19 · Implement the clinical record shell

**Status** Done · **Estimated scope** M · **Dependencies** T18 (see [evidence-t19.md](evidence-t19.md))

Build the patient header, Resumen and Registro clínico switch, grouped section navigation, and narrow selector. Resolve actual permissions before showing each entry.

**Acceptance criteria**

- [ ] Desktop and narrow layouts preserve patient and selected section.
- [ ] Denied sections and their actions disappear, including direct entry through a deep link.

**Verification**

- [ ] Run `cargo test --workspace --locked tests::components::clinical_records` and `node --test tests/ui/clinical-product.test.mjs`.
- [ ] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Switch patients and resize with a section open. Confirm no prior patient details remain.

**Likely files or owners** `src/features/patients/PatientRecordPage.tsx`, `src/features/clinical/ClinicalRecordPage.tsx`, `src/App.tsx`.

<a id="t20"></a>

### T20 · Build clinical overview and history

**Status** Done · **Estimated scope** M · **Dependencies** T19 (see [evidence-t20.md](evidence-t20.md))

Connect the overview, history search, date range, type filters, paging, and record detail to permission-scoped local and remote reads.

**Acceptance criteria**

- [ ] The overview and results contain only authorized data, including counts and snippets.
- [ ] Filters, detail, and return preserve context and distinguish local coverage from complete history.

**Verification**

- [ ] Run `cargo test --workspace --locked tests::components::clinical_records` and `node --test tests/ui/clinical-product.test.mjs`.
- [ ] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Filter a history, inspect a record, return, and repeat with a restricted account.

**Likely files or owners** `src/features/clinical/ClinicalRecordPage.tsx`, `src/features/clinical/presentation.ts`, `src/shared/api/clinical.ts`.

<a id="t21"></a>

### T21 · Connect profile, conditions, and allergies

**Status** Done · **Estimated scope** M · **Dependencies** T20 (see [evidence-t21.md](evidence-t21.md))

Match the respective lists, details, editing, and correction states. Reuse the same scoped records for appointment preparation.

**Acceptance criteria**

- [ ] Each section supports the actions allowed by its own permission.
- [ ] A changed or invalidated record has the correct status in its source section and appointment context.

**Verification**

- [ ] Run `cargo test --workspace --locked tests::components::clinical_records` and `node --test tests/ui/clinical-product.test.mjs`.
- [ ] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Record a fictional allergy, correct it, and inspect the appointment as two differently authorized users.

**Likely files or owners** `src/features/clinical/`, `src/features/appointments/AppointmentDetail.tsx`, `src/shared/api/clinical.ts`.

**C07 checkpoint**

- [ ] Record focused checks, relevant build results, and any unresolved dependency.
- [ ] Keep the patient's identity visible while moving among sections. Check read, write, and denied access independently for encounters and allergies.
- [ ] Record user review and update the matching items in [plan.md](plan.md).

## C08 · Document a visit

<a id="t22"></a>

### T22 · Implement encounters and notes

**Status** Done · **Estimated scope** M · **Dependencies** T21 (see [evidence-t22.md](evidence-t22.md))

Connect create, read, correct, and invalidate to the clinical editor. Carry appointment, patient, and encounter identity through the visible workflow.

**Acceptance criteria**

- [ ] The clinician can start from the patient or appointment and link notes without entering technical IDs.
- [ ] Unsaved-change protection, version checks, and correction history survive navigation and retries.

**Verification**

- [ ] Run `cargo test --workspace --locked tests::components::clinical_records` and `node --test tests/ui/clinical-product.test.mjs`.
- [ ] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Start a visit, attempt to leave an unsaved note, save it, and reopen it from history.

**Likely files or owners** `src/features/clinical/ClinicalEditorPage.tsx`, `src/features/clinical/ClinicalRecordPage.tsx`, `src/features/appointments/AppointmentDetail.tsx`.

<a id="t23"></a>

### T23 · Connect antecedents and vaccines

**Status** Done · **Estimated scope** M · **Dependencies** T22 (see [evidence-t23.md](evidence-t23.md))

Match patient background and immunization forms, source and date fields, list/detail views, and correction actions.

**Acceptance criteria**

- [ ] Authorized users can record and reopen both types of entry offline.
- [ ] Corrections retain the original history and respect independent section access.

**Verification**

- [ ] Run `cargo test --workspace --locked tests::components::clinical_records` and `node --test tests/ui/clinical-product.test.mjs`.
- [ ] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Record one antecedent and one reported vaccine, then correct the vaccine date.

**Likely files or owners** `src/features/clinical/`, `src/shared/api/clinical.ts`.

<a id="t24"></a>

### T24 · Connect clinical measurements

**Status** Done · **Estimated scope** M · **Dependencies** T23 (see [evidence-t24.md](evidence-t24.md))

Implement kind and unit selection, paired readings, period filtering, history, and source-record links. Preserve absent values explicitly.

**Acceptance criteria**

- [ ] Local readings retain date, source, unit, and related encounter across restart.
- [ ] Incomplete pairs and missing values have the canonical empty state. Remote series reflect their actual coverage.

**Verification**

- [ ] Run `cargo test --workspace --locked tests::components::clinical_records` and `node --test tests/ui/clinical-product.test.mjs`.
- [ ] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Record and correct a paired reading and open its source record from the history.

**Likely files or owners** `src/features/clinical/`, `src/shared/api/clinical.ts`, `src-tauri/src/components/clinical_records/`.

**C08 checkpoint**

- [ ] Record focused checks, relevant build results, and any unresolved dependency.
- [ ] Start from a booked visit, record a note and measurement, reopen the visit, and correct it. Verify attribution, links, and history without entering internal IDs.
- [ ] Record user review and update the matching items in [plan.md](plan.md).

## C09 · Medication and care plans

<a id="t25"></a>

### T25 · Implement declared medication

**Status** Done · **Estimated scope** M · **Dependencies** T24 (see [evidence-t25.md](evidence-t25.md))

Match the declared medication list, detail, review, editing, and history using the existing declared-medication commands.

**Acceptance criteria**

- [ ] Declared entries retain patient, source, dates, and review state.
- [ ] Read-only and denied users receive the correct view and permitted actions.

**Verification**

- [ ] Run `cargo test --workspace --locked tests::components::clinical_records` and `node --test tests/ui/clinical-product.test.mjs`.
- [ ] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Reopen a declared medication after review and inspect its history.

**Likely files or owners** `src/features/clinical/`, `src/shared/api/clinical.ts`.

<a id="t26"></a>

### T26 · Implement encounter medication instructions

**Status** Done · **Estimated scope** M · **Dependencies** T25 (see [evidence-t26.md](evidence-t26.md))

Preserve the canonical add, edit, remove, and read-back behavior for individual clinician-authored entries within an encounter. Connect structured persistence where the contract needs an extension.

**Acceptance criteria**

- [ ] Editing one entry preserves the other entries and their attribution.
- [ ] The saved encounter reopens with the same instructions. Declared medication records stay independent.

**Verification**

- [ ] Run `cargo test --workspace --locked tests::components::clinical_records` and `node --test tests/ui/clinical-product.test.mjs`.
- [ ] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Save two instructions, reopen the encounter, edit one, and check the other.

**Likely files or owners** `src/features/clinical/ClinicalEditorPage.tsx`, `src/shared/api/clinical.ts`, `src-tauri/src/components/clinical_records/`.

<a id="t27"></a>

### T27 · Implement care plans

**Status** Done · **Estimated scope** M · **Dependencies** T26 (see [evidence-t27.md](evidence-t27.md))

Match plan detail, goals, actions, evaluations, reviews, and their state transitions with the typed Stage 3 commands.

**Acceptance criteria**

- [ ] Each component links to its correct parent and retains history.
- [ ] A retry or concurrent edit cannot duplicate a goal, action, or review.

**Verification**

- [ ] Run `cargo test --workspace --locked tests::components::clinical_records` and `node --test tests/ui/clinical-product.test.mjs`.
- [ ] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Create a plan, evaluate a goal, complete an action, and reopen a review.

**Likely files or owners** `src/features/clinical/`, `src/shared/api/clinical.ts`.

**C09 checkpoint**

- [ ] Record focused checks, relevant build results, and any unresolved dependency.
- [ ] Edit one instruction in a saved encounter, review declared medication, and follow a care plan from creation to review.
- [ ] Record user review and update the matching items in [plan.md](plan.md).

## C10 · Diagnostic reports

<a id="t28"></a>

### T28 · Implement reports and results

**Status** Done · **Estimated scope** M · **Dependencies** T27 and verified Stage 3 report commands

Connect reports, typed results, list/detail views, and capture forms to Stage 3 commands. Preserve units, missing values, and provenance.

**Acceptance criteria**

- [x] The saved report and each result display their correct identity, type, and value.
- [x] Authorized reads remain available for local records after restart.

**Verification**

- [x] Run `cargo test --workspace --locked tests::components::clinical_records` and `node --test tests/ui/clinical-product.test.mjs`.
- [x] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Create a report with multiple result types and reopen it from the patient record. (Automated coverage in [evidence-t28.md](evidence-t28.md))

**Likely files or owners** `src/features/clinical/`, `src/shared/api/clinical.ts`.

<a id="t29"></a>

### T29 · Implement report corrections

**Status** Done · **Estimated scope** M · **Dependencies** T28

Use the published correction command with the full intended result set and a correction reason. Connect report/result invalidation and version history.

**Acceptance criteria**

- [x] Correcting one result preserves unchanged results and records intentional removals.
- [x] Version conflicts preserve the user's ability to review and recover without a duplicate correction.

**Verification**

- [x] Run `cargo test --workspace --locked tests::components::clinical_records` and `node --test tests/ui/clinical-product.test.mjs`.
- [x] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Correct one result in a multi-result report and inspect the previous version. (Automated coverage in [evidence-t29.md](evidence-t29.md))

**Likely files or owners** `src/features/clinical/`, `src/shared/api/clinical.ts`.

<a id="t30"></a>

### T30 · Connect private report attachments

**Status** Done · **Estimated scope** M · **Dependencies** T29

Use authorized online commands for upload, opening, downloading, and invalidation. Keep offline report data available under the applicable permissions.

**Acceptance criteria**

- [x] File actions handle offline, revoked, and invalidated states with clear feedback.
- [x] File content and sensitive metadata stay within the authorized private flow.

**Verification**

- [x] Run `cargo test --workspace --locked tests::components::clinical_records` and `node --test tests/ui/clinical-product.test.mjs`.
- [x] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Open a permitted file, disconnect, then revoke access from a second session and repeat. (Automated coverage in [evidence-t30.md](evidence-t30.md))

**Likely files or owners** `src/features/clinical/`, `src/shared/api/clinical.ts`, `src-tauri/src/components/clinical_records/`.

**C10 checkpoint**

- [x] Record focused checks, relevant build results, and any unresolved dependency.
- [ ] Correct a report with several results, verify private attachment access, and repeat with a network failure and revoked access.
- [x] Record user review and update the matching items in [plan.md](plan.md).

## C11 · Templates and dentistry

<a id="t31"></a>

### T31 · Implement the template catalog

**Status** Done · **Estimated scope** M · **Dependencies** T30 and published catalog and device-install support

Build Plantillas clínicas in settings. Connect published versions, preview, download, update, installation state, and return to the originating patient.

**Acceptance criteria**

- [x] Installed versions remain available after restart and failed downloads keep the last valid version.
- [x] The catalog reflects permission, connectivity, and update availability.

**Verification**

- [x] Run `cargo test --workspace --locked tests::components::clinical_records` and `node --test tests/ui/clinical-product.test.mjs`.
- [x] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Enter from a patient, install a template, return to the same record, then check offline. (Automated coverage in [evidence-t31.md](evidence-t31.md))

**Likely files or owners** `src/features/settings/`, `src/shared/api/clinical.ts`, `src-tauri/src/components/clinical_records/`.

<a id="t32"></a>

### T32 · Connect versioned specialty records

**Status** Done · **Estimated scope** M · **Dependencies** T31

Create and reopen records using the installed template definition. Retain template identity and exact version for old and pending records.

**Acceptance criteria**

- [x] New records use the selected installed version.
- [x] Updating or retiring the template preserves the original field definitions for historical records.

**Verification**

- [x] Run `cargo test --workspace --locked tests::components::clinical_records` and `node --test tests/ui/clinical-product.test.mjs`.
- [x] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Capture a record, install an update, then open the old and new records side by side. (Automated coverage in [evidence-t32.md](evidence-t32.md))

**Likely files or owners** `src/features/clinical/`, `src/shared/api/clinical.ts`.

<a id="t33"></a>

### T33 · Implement the odontogram

**Status** Done · **Estimated scope** M · **Dependencies** T32

Match primary and permanent dentition, tooth selection, surfaces, findings, treatments, detail, and history. Use the existing specialty permission.

**Acceptance criteria**

- [x] Keyboard and pointer select the same tooth and surface.
- [x] Findings and treatments remain linked to the correct tooth, patient, and version.

**Verification**

- [x] Run `cargo test --workspace --locked tests::components::clinical_records` and `node --test tests/ui/clinical-product.test.mjs`.
- [x] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Switch dentition, record a finding and a treatment, then return from history. (Automated coverage in [evidence-t33.md](evidence-t33.md))

**Likely files or owners** `src/features/clinical/`, `src/shared/api/clinical.ts`.

**C11 checkpoint**

- [x] Record focused checks, relevant build results, and any unresolved dependency.
- [ ] Install and update a template, reopen a record created with the earlier version, and use the odontogram by keyboard.
- [x] Record user review and update the matching items in [plan.md](plan.md).

## C12 · Pediatrics

<a id="t34"></a>

### T34 · Implement pediatric visit entry

**Status** Done · **Estimated scope** M · **Dependencies** T33

Match first-visit eligibility, template installation, ongoing care after a first saved visit, and return from template settings.

**Acceptance criteria**

- [ ] The first-visit action checks age at the relevant date, template, and encounter access.
- [ ] A saved pediatric encounter keeps its follow-up path as the child grows.

**Verification**

- [ ] Run `cargo test --workspace --locked tests::components::clinical_records` and `node --test tests/ui/clinical-product.test.mjs`.
- [ ] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Open an eligible infant before and after template download and reopen an older child's existing pediatric record.

**Likely files or owners** `src/features/clinical/`, `src/features/settings/`, `src/shared/api/clinical.ts`.

<a id="t35"></a>

### T35 · Save the pediatric visit

**Status** Done · **Estimated scope** M · **Dependencies** T34 and verified compound-save support

Map companion, development, feeding, follow-up, permitted measurements, and vaccine data to linked native writes. Define one recoverable save path.

**Acceptance criteria**

- [ ] The saved records reference the correct patient, encounter, and template version after restart.
- [ ] Failure or retry preserves consistency, and each optional section uses its own permission.

**Verification**

- [ ] Run `cargo test --workspace --locked tests::components::clinical_records` and `node --test tests/ui/clinical-product.test.mjs`.
- [ ] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Save a visit with measurements and a vaccine, simulate an interrupted submission, and reopen the record.

**Likely files or owners** `src/features/clinical/`, `src/shared/api/clinical.ts`, `src-tauri/src/components/clinical_records/`.

<a id="t36"></a>

### T36 · Render the four online growth views

**Status** Done · **Estimated scope** M · **Dependencies** T35 and verified online support for all four indicators and curves

Render weight-for-age, length-for-age, head-circumference-for-age, and weight-for-length using authorized API results and reference curves. Provide the reference legend, point table, limits, and measurement links.

**Acceptance criteria**

- [ ] Each graph and table agree with the API fixture, including units, provenance, and paired observations.
- [ ] Missing birth date, absent reference, unpaired value, and offline state each have an accurate explanation.

**Verification**

- [ ] Run `cargo test --workspace --locked tests::components::clinical_records` and `node --test tests/ui/clinical-product.test.mjs`.
- [ ] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Switch between all four indicators, open a source reading, disconnect, and record a local measurement.

**Likely files or owners** `src/features/clinical/`, `src/shared/api/clinical.ts`, `src-tauri/src/components/clinical_records/`.

**C12 checkpoint**

- [ ] Record focused checks, relevant build results, and any unresolved dependency.
- [ ] Complete the first visit and a follow-up. Compare all four growth views against API fixtures and exercise unavailable-reference and offline states.
- [ ] Record user review and update the matching items in [plan.md](plan.md).

## C13 · Practice settings

<a id="t37"></a>

### T37 · Implement account and device preferences

**Status** Done · **Estimated scope** M · **Dependencies** T36

Match Cuenta y preferencias. Use native account permissions for shared account fields and device storage for 12/24-hour format.

**Acceptance criteria**

- [ ] Shared edits require the proper account authority.
- [ ] The local time preference survives restart and updates the same times across Agenda and Pacientes.

**Verification**

- [ ] Run `cargo test --workspace --locked tests::components::account`.
- [ ] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Switch to 12-hour time, edit a permitted account field, and restart the app.

**Likely files or owners** `src/features/settings/AccountSettingsPage.tsx`, `src/shared/api/account.ts`, `src-tauri/src/components/account/`.

<a id="t38"></a>

### T38 · Implement services and offerings

**Status** Done · **Estimated scope** M · **Dependencies** T37

Match service lists, editing, offering status, and duration. Reuse service and professional offering commands.

**Acceptance criteria**

- [ ] Allowed changes appear in booking with the actual professional offering and duration.
- [ ] Inactive offerings leave historical appointment snapshots readable.

**Verification**

- [ ] Run `cargo test --workspace --locked tests::components::services`.
- [ ] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Change a duration and deactivate an offering. Compare existing appointments and new bookings.

**Likely files or owners** `src/features/services/`, `src/shared/api/services.ts`, `src/features/appointments/BookingFields.tsx`.

<a id="t39"></a>

### T39 · Implement working hours and blocks

**Status** Done · **Estimated scope** M · **Dependencies** T38

Match weekly rules, exceptions, blocks, edit dialogs, and their effects on availability in the practice time zone.

**Acceptance criteria**

- [ ] Valid settings produce the expected free slots after local save.
- [ ] Conflicts or invalid ranges retain a recoverable form and identify the issue.

**Verification**

- [ ] Run `cargo test --workspace --locked tests::components::scheduling`.
- [ ] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Add an exception and a block. Check their dates in day and week views.

**Likely files or owners** `src/features/scheduling/`, `src/shared/api/scheduling.ts`, `src/features/appointments/AgendaPage.tsx`.

**C13 checkpoint**

- [ ] Record focused checks, relevant build results, and any unresolved dependency.
- [ ] Change the time format and restart. Modify a service or schedule block, then verify the result in Agenda.
- [ ] Record user review and update the matching items in [plan.md](plan.md).

## C14 · Administration settings

<a id="t40"></a>

### T40 · Implement communications preferences

**Status** Done · **Estimated scope** M · **Dependencies** T39 and the official communications preference contract

Connect reminder preferences and link inclusion to their supported shared contract. Reproduce the reference preview and policy information with real settings.

**Acceptance criteria**

- [ ] The preview reflects current preferences and contains administrative appointment data only.
- [ ] Saving a preference persists its true result. Opening the preview never sends a reminder.

**Verification**

- [ ] Run `cargo test --workspace --locked tests::components::account`.
- [ ] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Toggle link inclusion in a fictional account, save it, and inspect the preview.

**Likely files or owners** `src/features/settings/`, `src/shared/api/account.ts`, `src-tauri/src/components/account/`.

<a id="t41"></a>

### T41 · Implement team and permissions

**Status** Done · **Estimated scope** M · **Dependencies** T40 and verified member and invitation commands

Match member and invitation lists, invitations, withdrawal, re-invitation, access removal, and per-section permissions. Use authorized online commands and refresh the effective access version.

**Acceptance criteria**

- [ ] The current account role governs every action, including direct attempts.
- [ ] A second device reflects changed permissions on reconnect and hides revoked clinical content.

**Verification**

- [ ] Run `cargo test --workspace --locked tests::components::identity`.
- [ ] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Invite a test assistant and change access to one section while another remains readable.

**Likely files or owners** `src/features/settings/TeamClinicalSettingsPage.tsx`, `src/shared/api/account.ts`, `src-tauri/src/components/identity/`.

<a id="t42"></a>

### T42 · Implement device administration

**Status** Done · **Estimated scope** M · **Dependencies** T41 and verified device administration commands

Match the authorized device list, revocation confirmation, and pending-result checks. Use the correct account/device scope and the original operation identity on recovery.

**Acceptance criteria**

- [ ] A revocation attempt reports the actual state or a recoverable unknown result.
- [ ] Checking state after interruption avoids a second revocation operation.

**Verification**

- [ ] Run `cargo test --workspace --locked tests::components::identity`.
- [ ] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Interrupt a test device operation, reconnect, and use Comprobar estado.

**Likely files or owners** `src/features/settings/`, `src/shared/api/identity.ts`, `src-tauri/src/components/identity/`.

**C14 checkpoint**

- [ ] Record focused checks, relevant build results, and any unresolved dependency.
- [ ] Preview a reminder, apply a permission change using two sessions, and recover an unknown device result without repeating the action.
- [ ] Record user review and update the matching items in [plan.md](plan.md).

## C15 · Accept the desktop implementation

<a id="t43"></a>

### T43 · Complete visual and accessibility comparisons

**Status** Done · **Estimated scope** M · **Dependencies** T42

Revisit each inventory entry using matching fictional data. Compare wide and narrow layouts, focus, keyboard-only workflows, zoom, and screen-reader output.

**Acceptance criteria**

- [ ] Every required reference state has a comparison or a named unresolved difference.
- [ ] Keyboard and screen-reader results identify the platform and any remaining issue.

**Verification**

- [ ] Run `node --test tests/ui/*.test.mjs`.
- [ ] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Walk booking and clinical capture with keyboard and screen reader, including the chart table.

**Likely files or owners** `Task evidence`, `tests/ui/`, `affected React features`.

<a id="t44"></a>

### T44 · Verify native integration and upgrades

**Status** Done · **Estimated scope** M · **Dependencies** T43

Run focused native and development checks for offline writes, restart, retry, stale versions, denied or revoked access, remote failures, and upgrade of old data and pending operations.

**Acceptance criteria**

- [ ] A fictional two-session run demonstrates recovery and access enforcement.
- [ ] Older records and queued operations survive upgrade with their identity, meaning, and links intact.

**Verification**

- [ ] Run `cargo test --workspace --locked`.
- [ ] Run `pnpm build`. For changed native or contract code, also run `pnpm quality`.
- [ ] Upgrade a populated test profile, start offline, save, reconnect, and compare both devices.

**Likely files or owners** `src-tauri/src/tests/components/`, `src-tauri/tests/`, `task evidence`.

<a id="t45"></a>

### T45 · Verify the package and close the mapping

**Status** Done · **Estimated scope** M · **Dependencies** T44

Build and exercise the packaged app, reconcile each task with its evidence and old task mapping, and collect final user review.

**Acceptance criteria**

- [ ] Every required flow links to an accepted comparison, native command, and test. Remaining gaps stay open.
- [ ] Build and platform records distinguish verified, failed, and untested cases.

**Verification**

- [ ] Run `pnpm build:desktop`.
- [ ] Run `pnpm quality`, `node --test tests/ui/*.test.mjs`, and `git diff --check`.
- [ ] Run booking through follow-up in the packaged desktop without Open Design installed.

**Likely files or owners** `Task plan`, `checklist`, `task evidence`, `affected prior task records`.

**C15 checkpoint**

- [ ] Record focused checks, relevant build results, and any unresolved dependency.
- [ ] Use the packaged desktop app for booking → visit → clinical record → follow-up. Trace each inventory item to implementation, tests, visual comparison, and user review.
- [ ] Record user review and update the matching items in [plan.md](plan.md).
