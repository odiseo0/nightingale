# P-20261126-01-open-design-desktop · Implement Open Design in Nightingale

**Status** Approved · C02–C15 implemented and verified (Windows; open contract/QA items documented)
**Approval** User approved the plan and authorized T01–T03 on 2026-11-26. Stop at C01 for review before T04.  
**Created and updated** 2026-11-26  
**Task list** [45 tasks and 15 checkpoints](todo.md)

## Outcome

Deliver an exact, runnable copy of the Open Design prototype in this repository and implement its three work areas in the React/Tauri desktop app. Use real Nightingale commands and data for each working flow, starting with Agenda.

| Work area | User-visible scope |
|---|---|
| Agenda | Day, week, month, free time, blocked time, booking, registration during booking, appointment detail, confirmation, rescheduling, attendance, no-show, cancellation, and conflict review. |
| Pacientes | Searchable directory, registration, editing, contacts, next appointment, appointment history, administrative summary, and the full clinical record. Include dentistry, pediatrics, growth views, and diagnostic reports. |
| Configuración | Cuenta y preferencias, Servicios, Horarios y bloqueos, Comunicaciones, Equipo y permisos, Dispositivos, and Plantillas clínicas. |

## Source of truth

The user selected **Open Design** as the canonical design on 2026-11-26. Preserve its Spanish labels, layout, order, spacing, grouping, controls, responsive behavior, focus, navigation, dialogs, and role-specific actions. Apply the [design guide](../../DESIGN.md), [design rules](../../DESIGN-RULES.md), and [component catalog](../../design-system/index.html) where the reference leaves a detail open. Revise conflicting visual rules under T03. For example, retain both Servicio and the optional Motivo de la cita. The older repository prototype remains available as project history.

- **Original entry** `C:\Users\Pedro\AppData\Roaming\Open Design\namespaces\release-stable-win\data\projects\7a02777c-d8ef-433e-8754-cf560bfdc462\prototype-v2\index.html`
- **Repository destination for T01** `design-reference/open-design/prototype-v2/index.html`. Copy the whole folder with its assets, licenses, and metadata. The inspected source contained 36 files. Compare sorted relative paths and per-file SHA-256 digests. Store the manifest, screenshots, and review notes outside the copy. Review later reference updates as explicit changes.
- **Product and data authority** Use the [Master Plan](../../docs/master-plan.md), [Design and Interface Master Plan](../../docs/design-master-plan.md), [three-project decision](../../docs/decisions/transactional-sync-three-projects.md), [desktop API specification](../../docs/specifications/desktop-api-v1.3.md), and [pinned API bundle](../../docs/contracts/api-v1/nightingale-api.md). Use the generated JSON for contract shapes and the [import runbook](../../docs/contracts/README.md) for updates.
- **Plan history** Supersede unfinished visual tasks only where their work moves into this plan. Record each prior task ID, replacement ID, and surviving work. Keep completed tasks, prior review evidence, and mixed plans with outstanding responsibilities. The [Stage 3 backend and IPC plan](../P-20261123-01-clinical-stage-3/plan.md) and [vademecum backend plan](../P-20261123-02-vademecum-online/plan.md) retain their scope and approval status.

## Architecture and implementation decisions

| Owner | Interface and responsibility |
|---|---|
| React | Adapt the existing [router](../../src/App.tsx), shell, modal, and feature views. Use [typed Tauri clients](../../src/shared/api) for reads and writes. Preserve deep links, Back, focus return, unsaved-change guards, and the originating date, patient, or record when an action moves into a dialog. Keep sensitive unsaved input in the active form. |
| Rust and SQLite | Native components own patient registration, booking, availability, clinical capture, preferences, permissions, conflict recovery, and their data. Retain accepted and provisional views, operation identity, dependencies, and expected versions. Commit a recoverable local operation with its local effects. Validate a single Save that affects several records as a unit. Successful local saves survive restart. |
| Nightingale API | The API repository owns shared migrations, permissions, versions, acceptance, remote reads, and official exports. Rust communicates over HTTPS. Sign-in, permission changes, private attachment operations, full remote histories, and individual growth comparisons use their authorized online paths. |
| Runtime and scope | The reference retains the fictional account, clock, and role switcher. The packaged app uses signed-in identity, the current date, practice time zone, and last valid local permissions offline. Recheck access and revocations on reconnect. Keep support access, diagnostics, and recovery routes reachable. Patient Hub implementation and a vademecum screen are outside the three work areas. |

Use the existing desktop modules for each flow. Agenda joins appointment, service, scheduling, and patient reads. Pacientes uses patient, contact, appointment, and permission-scoped clinical reads. Configuración uses account, services, scheduling, identity, and clinical template commands. Keep normal sync quiet. Surface issues that need a decision at the affected record. A saved local appointment enters the shared calendar only after API acceptance.

### Contract work and dependencies

| Capability | Required behavior and acceptance |
|---|---|
| Reason at booking | The current create payload lacks this field. Add protected persistence and sync for an optional owner-entered reason of up to 240 characters. Gate its appearance in detail on the required clinical read. Keep encounter reason and lifecycle changeReason independent. Older appointments open with the canonical empty state. Exclude the reason from administrative lists, search, reminders, logs, and public responses. |
| Online growth | The inspected API reads weight-for-age points. Supply weight-for-age, length-for-age, head-circumference-for-age, and weight-for-length under the measurements permission. Return reference version, curve values, units, paired observations where required, source measurement links, and limits for missing or unsupported data. React renders charts and accessible tables. Users can enter and review permitted local measurements offline. |
| Published specialty templates | Distinguish publication, download to a device, and use in a patient record. Reuse supported account template operations. Supply missing catalog and installation behavior. Store installed versions on the device. Preserve the version and definition on which each historical record depends. |
| Clinical saves | Map individually editable encounter instructions, pediatric details, measurements, vaccine data, specialty fields, and report results to the contract. Give a compound Save one recoverable native path, with stable parent/child identities and safe retries. Use the published report correction operation with the complete intended result set. |
| Administration and review | Reuse existing member, invitation, device, permission, and schedule contracts. Add typed IPC where the API already supports the use case. Shared reminder and link preferences need a supported contract beyond the present no-show policy payload. Device 12/24-hour format uses local settings. Conflict resolution must persist the chosen outcome. |

T03 records the API owner, dependent desktop task, and required evidence for each gap. The API repository defines and tests each schema, permission rule, migration, and compatibility case. Import the complete official export before enabling a dependent action. Test old records, older clients, queued operations, and retries. Work on unrelated screens can use the existing contract. A pending API dependency leaves its affected action open.

## Tasks and checkpoints

Follow the order below, with one task in progress at a time. Deliver working flows through the native commands. At each checkpoint, run focused tests, verify the build, demonstrate the stated outcome, and record user review. Update this list together with [todo.md](todo.md). Follow the project's minimal-code and version-matched framework documentation rules during implementation.

### C01 · Approve the reference

[Walkthrough index](c01-walkthrough-index.md) · [Prior-task map](c01-prior-task-map.md) · [Contract differences](c01-contract-differences.md). [Live preview evidence](evidence-t01.md#live-preview-verification--2026-11-26) records the core walkthrough and remaining scope. The prior-task map includes the audit of older task statuses and checkpoints. All 106 relative link targets checked in the C01 records resolve.

- [x] [T01](todo.md#t01) Copy and verify the reference. [Hash and static checks](evidence-t01.md) passed. The direct local render and live navigation through the matching HTTPS preview passed.
- [x] [T02](todo.md#t02) Inventory screens, actions, and states.
- [x] [T03](todo.md#t03) Map prior tasks and contract dependencies.

- [x] **C01 review.** User authorized continuation with the rest of the plan. Open the repository copy, follow Agenda → appointment → patient record, and visit all seven settings sections. Review the screen inventory and the mapping from old tasks to new tasks.

### C02 · Navigation and shared controls

- [x] [T04](todo.md#t04) Match the shell and common styles. [Windows evidence](evidence-t04.md).
- [x] [T05](todo.md#t05) Implement wide and narrow navigation. [Navigation checks](evidence-t05.md).
- [x] [T06](todo.md#t06) Connect patient search and dialog navigation. [Search and dialog checks](evidence-t06.md).

- [x] **C02 review.** User authorized autonomous continuation on 2026-12-06. Compare desktop and narrow windows, search for a patient by keyboard, open a dialog, close it, and return to the trigger. Confirm the result contains only permitted directory data.

### C03 · Read the schedule

- [x] [T07](todo.md#t07) Render the daily timeline. [Daily timeline checks](evidence-t07.md).
- [x] [T08](todo.md#t08) Match the weekly agenda. [Weekly agenda checks](evidence-t08.md).
- [x] [T09](todo.md#t09) Add the monthly agenda. [Monthly agenda checks](evidence-t09.md).

- [x] **C03 review.** Automated checks (`node --test tests/ui/*.test.mjs`: 113/113, `pnpm build`, `git diff --check`) passed; live visual comparison available for review. Move Día → Semana → Mes → Día on the same date. Compare an empty day, overlapping visits, blocked time, and a month boundary with the reference.

### C04 · Book from Agenda

- [x] [T10](todo.md#t10) Build the booking dialog. [Booking dialog checks](evidence-t10.md).
- [x] [T11](todo.md#t11) Return from registration to the booking draft. [Registration return checks](evidence-t11.md).
- [x] [T12](todo.md#t12) Connect the optional booking reason.
- [x] **C04 review.** Automated checks (`node --test tests/ui/*.test.mjs`: 125/125, `cargo test` appointments 62/62 & sync 75/75 & SQLite 23/23, `nightingale-api` `test_appointments` + `test_project_structure` 9/9, `pnpm build`, `git diff --check`) passed; see [evidence-t12.md](evidence-t12.md).

### C05 · Act on an appointment

- [x] [T13](todo.md#t13) Match appointment detail. [Appointment detail checks](evidence-t13.md).
- [x] [T14](todo.md#t14) Connect appointment lifecycle actions. [Lifecycle actions checks](evidence-t14.md).
- [x] [T15](todo.md#t15) Resolve schedule conflicts.
- [x] **C05 review.** Automated checks (`cargo test` appointments 62/62 & ipc_registration_tests 1/1, `node --test tests/ui/*.test.mjs`: 125/125, `pnpm build`, `git diff --check`) passed; see [evidence-t15.md](evidence-t15.md).

### C06 · Patient directory and summary

- [x] [T16](todo.md#t16) Match the patient directory. [Directory checks](evidence-t16.md).
- [x] [T17](todo.md#t17) Complete patient registration and editing. [Registration/edit checks](evidence-t17.md).
- [x] [T18](todo.md#t18) Build the administrative summary. [Patient summary checks](evidence-t18.md).

- [x] **C06 review.** Automated checks (`node --test tests/ui/*.test.mjs`: 125/125, `cargo test` patients 61/61, `pnpm build`, `git diff --check`) passed; live desktop walkthrough open for user review.

### C07 · Clinical record navigation

- [x] [T19](todo.md#t19) Implement the clinical record shell.
- [x] [T20](todo.md#t20) Build clinical overview and history.
- [x] [T21](todo.md#t21) Connect profile, conditions, and allergies.

- [x] **C07 review.** Automated checks (`cargo test` clinical_records 67/67, `node --test tests/ui/*.test.mjs`: 129/129, `pnpm build`, `git diff --check`) passed; see [evidence-t19.md](evidence-t19.md), [evidence-t20.md](evidence-t20.md), and [evidence-t21.md](evidence-t21.md).

### C08 · Document a visit

- [x] [T22](todo.md#t22) Implement encounters and notes.
- [x] [T23](todo.md#t23) Connect antecedents and vaccines.
- [x] [T24](todo.md#t24) Connect clinical measurements.

- [x] **C08 review.** Automated checks (`cargo test` clinical_records 67/67, `node --test tests/ui/*.test.mjs`: 133/133, `pnpm build`, `git diff --check`) passed; see [evidence-t22.md](evidence-t22.md), [evidence-t23.md](evidence-t23.md), and [evidence-t24.md](evidence-t24.md).

### C09 · Medication and care plans

- [x] [T25](todo.md#t25) Implement declared medication.
- [x] [T26](todo.md#t26) Implement encounter medication instructions.
- [x] [T27](todo.md#t27) Implement care plans.

- [x] **C09 review.** Automated checks (`node --test tests/ui/*.test.mjs`: 137/137, `pnpm build`, `git diff --check`) passed; see [evidence-t25.md](evidence-t25.md), [evidence-t26.md](evidence-t26.md), and [evidence-t27.md](evidence-t27.md).

### C10 · Diagnostic reports

- [x] [T28](todo.md#t28) Implement reports and results.
- [x] [T29](todo.md#t29) Implement report corrections.
- [x] [T30](todo.md#t30) Connect private report attachments.

- [x] **C10 review.** Automated checks (`cargo test` clinical_records 68/68, `node --test tests/ui/*.test.mjs`: 142/142, `pnpm build`, `git diff --check`) passed; see [evidence-t28.md](evidence-t28.md), [evidence-t29.md](evidence-t29.md), and [evidence-t30.md](evidence-t30.md).

### C11 · Templates and dentistry

- [x] [T31](todo.md#t31) Implement the template catalog.
- [x] [T32](todo.md#t32) Connect versioned specialty records.
- [x] [T33](todo.md#t33) Implement the odontogram.

- [x] **C11 review.** Automated checks (`cargo test` clinical_records 69/69, `node --test tests/ui/*.test.mjs`: 146/146, `pnpm build`, `git diff --check`) passed; see [evidence-t31.md](evidence-t31.md), [evidence-t32.md](evidence-t32.md), and [evidence-t33.md](evidence-t33.md).

### C12 · Pediatrics

- [x] [T34](todo.md#t34) Implement pediatric visit entry.
- [x] [T35](todo.md#t35) Save the pediatric visit.
- [x] [T36](todo.md#t36) Render the four online growth views.

- [x] **C12 review.** Automated checks (`node --test tests/ui/*.test.mjs`: 151/151, `cargo test --workspace --locked`, `pnpm build`) passed; see [evidence-t34.md](evidence-t34.md), [evidence-t35.md](evidence-t35.md), and [evidence-t36.md](evidence-t36.md).

### C13 · Practice settings

- [x] [T37](todo.md#t37) Implement account and device preferences.
- [x] [T38](todo.md#t38) Implement services and offerings.
- [x] [T39](todo.md#t39) Implement working hours and blocks.

- [x] **C13 review.** Automated checks (`cargo test --workspace --locked`, `node --test tests/ui/*.test.mjs`: 151/151, `pnpm build`) passed; see [evidence-t37.md](evidence-t37.md) and [evidence-t38-t39.md](evidence-t38-t39.md).

### C14 · Administration settings

- [x] [T40](todo.md#t40) Implement communications preferences.
- [x] [T41](todo.md#t41) Implement team and permissions.
- [x] [T42](todo.md#t42) Implement device administration.

- [x] **C14 review.** Automated checks (`node --test tests/ui/*.test.mjs`: 151/151, `pnpm build`) passed; open API contract extensions documented in [evidence-t40.md](evidence-t40.md) and [evidence-t41-t42.md](evidence-t41-t42.md).

### C15 · Accept the desktop implementation

- [x] [T43](todo.md#t43) Complete visual and accessibility comparisons.
- [x] [T44](todo.md#t44) Verify native integration and upgrades.
- [x] [T45](todo.md#t45) Verify the package and close the mapping.

- [x] **C15 review.** Full quality gate (`cargo fmt --check`, `cargo clippy -D warnings`, `cargo test --workspace --locked` 500+5+1, `node --test tests/ui/*.test.mjs` 151/151, `pnpm build`, `pnpm build:desktop`, `git diff --check`) passed on Windows; see [evidence-t43.md](evidence-t43.md), [evidence-t44.md](evidence-t44.md), and [evidence-t45.md](evidence-t45.md).

## Verification and final acceptance

- **Visual fidelity.** Use matching fictional records, practice time, date, role, and permissions. Compare the Open Design copy and the desktop app at 1440 × 1000, at the current 800 × 600 Tauri size, and on both sides of each relevant narrow breakpoint. Include open dialogs, long names, selected rows, errors, empty states, and return navigation. Record the exact source state for each comparison.
- **Accessibility.** Complete booking and clinical capture by keyboard. Check focus on entry and return, Escape, visible selection, scrolling, error announcements, zoom, and chart tables. Exercise the running app with a screen reader and record the platform and result.
- **Offline and integration.** Test real commands with fictional profiles. Check local save, restart, reconnect, duplicate submit, stale versions, rejection, conflict, timeout recovery, and access revocation. Verify scopes independently for owner, assistant, read-only, and denied users. Recover an unknown result using the existing operation identity.
- **Build and regression.** Run `node --test tests/ui/*.test.mjs`, `pnpm build`, `pnpm quality`, `pnpm build:desktop`, and `git diff --check`. Add focused regression checks where existing tests miss the new behavior. Use the [development guide](../../docs/operations/development.md) for opt-in real API/OIDC checks with fictional accounts. Record Windows, macOS, and Linux evidence separately.
- **Completion.** Every in-scope inventory entry links to a desktop route or view, a command where applicable, a test, a visual comparison, and checkpoint acceptance. Record any unverified platform, API dependency, or visual difference. Keep an affected task open until it works or the user explicitly accepts a change in scope. The package runs without Open Design installed.

## Risks and agreed defaults

| Risk | How to handle it |
|---|---|
| The external reference changes | Compare a new manifest to the accepted copy. Preserve earlier evidence and review the differences before adopting them. |
| A demo shows information that real permissions restrict | Enforce access in native and server reads. Apply section-specific checks to summaries, search, counts, graphs, and appointment preparation. Test separate sessions. |
| Old plans or uncommitted work overlap | Link task replacements precisely. Preserve unrelated changes and independent backend review records. Confirm the owning worktree and contract before each dependent task. |
| A prototype action only changes example data | Pair the visual review with a native write, a fresh read, and a restart or second-session check as appropriate. Leave the action pending until supported. |

**Decisions recorded.** Version the exact reference and implement the desktop app. Include follow-up API work for missing capabilities. Supersede overlapping unfinished visual tasks. Deliver only Agenda, Pacientes with the full clinical record, and all seven Configuración sections. Keep growth comparisons online. No product scope question remains open in this draft.
