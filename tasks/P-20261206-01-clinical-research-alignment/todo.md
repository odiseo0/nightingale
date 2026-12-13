# Task List: P-20261206-01-clinical-research-alignment

**Plan:** [plan.md](plan.md)
**Plan status:** Completed (C01–C02 accepted by user on 2026-12-11)
**Updated:** 2026-12-11

**Hard prerequisite for checkpoint closure:** `nightingale-api/tasks/P-20261206-01-specialty-clinical-research` **`C02` accepted**.

---

## T01: Cross-map clinical domains against current desktop baseline and Extend-vs-New matrix

**Status:** Done

**Description:** Produce a structured gap and alignment matrix comparing `nightingale-api/docs/specialty-clinical-domains.md` and the 12 NotebookLM sources (Pediatrics Blocks 1–4, Dentistry Blocks 1–4, 3 Additional Ideas, 4 Deepening Lines, Agenda–Clinical synergy) against the **current** desktop baseline (`P-20261126-01-open-design-desktop` `C02–C15` including `evidence-t31/t33/t34/t35/t36/t45`, `P-20261206-02-clinical-documents-desktop`, `P-20261206-03-vademecum-desktop-ui`, `c01-contract-differences.md`, and `docs/specifications/desktop-api-v1.3.md`), classifying each capability as `Covered`, `Extend existing module`, `New typed module`, `C11/C12 contract gap`, or `Pending SC-Oxx`.

**Acceptance criteria:**
- [x] Real code gaps are traced accurately without altering completed plans: `valid_tooth_fdi` `1..=5` temporal parity bug in `src-tauri/src/components/clinical_records/dentistry.rs`, `pediatric-helpers.ts`, `specialty-helpers.ts`, missing account-level module activation, pediatric measurements/LMS gaps, and `specialty="pediatrics"`.
- [x] All capabilities, 3 Additional Ideas, and 4 Deepening Lines list their owning repository (`nightingale-api` vs. `nightingale`) and whether they extend an existing module or require a new typed module.
- [x] No source code, SQLite migration, or generated contract file is modified.

**Verification:**
- [x] Focused check: verified all cited paths in `docs/`, `tasks/`, `src/`, and `src-tauri/` exist.
- [x] Git check: `git status --short` shows documentation/planning changes only.
- [x] Manual check: confirmed zero edits to `P-20261126-01`, `P-20261206-02`, or `P-20261206-03`.

**Evidence:** Recorded in [docs/specifications/specialty-clinical-modules.md](../../docs/specifications/specialty-clinical-modules.md) §2.

**Dependencies:** `nightingale-api/docs/specialty-clinical-domains.md`

---

## T02: Record future specialty UX surfaces in `docs/design-master-plan.md`

**Status:** Done

**Description:** Add a dedicated conceptual future-scope section to `docs/design-master-plan.md` (§35), strictly labeled `Propuesta UX` and `Pendiente` and compliant with §1 (no backlog, priorities, or task ordering), capturing: per-account specialty module activation settings, Pediatrics module surfaces (age-contextual well-child flow, LMS curves with corrected age/velocity/channel-crossing cues, immunization schedule view, neurodevelopment/screeners, clinician-confirmed weight-based dosing calculator with Vademecum strictly as side reference, printable parent deliverables), Dentistry module surfaces (3-layer + mixed-dentition odontogram, keyboard-first 6-point periodontogram, 5-phase + Plan A/B/C comparison without billing, session & dental lab traceability, comparative imaging, systemic cross-check banner), Odontopediatría composition, and editable Agenda–Clinical prompts.

**Acceptance criteria:**
- [x] Every added entry carries explicit `Propuesta UX` / `Pendiente` provenance per `docs/design-master-plan.md` §2 and obeys §1 (no backlog, tasks, priorities, or dates).
- [x] Explicitly preserves Open Design v2 precedence, per-account module visibility (with read-only historical preservation on deactivation), Vademecum read-only separation, and Hub/WhatsApp clinical exclusions.
- [x] Preserves Spanish typography and sync-invisibility rules.

**Verification:**
- [x] Formatting check: `git diff --check`.
- [x] Link check: verified relative markdown links in `docs/design-master-plan.md`.
- [x] Manual check: confirmed zero conflict with `P-20261126-01-open-design-desktop/plan.md`.

**Evidence:** Recorded in [docs/design-master-plan.md](../../docs/design-master-plan.md) §35.

**Dependencies:** T01

---

## C01: UX Scope, §1 Compliance, and Per-Account Isolation Review

**Status:** Done (accepted by user on 2026-12-11)

**Description:** Pause for user review of the alignment matrix (`specialty-clinical-modules.md` §2) and `docs/design-master-plan.md` §35 additions before accepting Fase 0 desktop deliverables.

**Verification:**
- [x] Manual check: user confirms `Propuesta UX` / `Pendiente` boundaries, §1 compliance, Vademecum vs. dosing separation, and per-account module isolation.

**Dependencies:** T02

---

## T03: Draft `docs/specifications/specialty-clinical-modules.md` (architecture checks and clinical verification)

**Status:** Done

**Description:** Create a dedicated specification draft `docs/specifications/specialty-clinical-modules.md` (keeping `docs/technical/components/clinical-records.md` clean) documenting: (1) all `tasks/README.md` §§94–111 architecture checks per module (Rust owner, SQLite state/Outbox/restart durability, account module gating + read-only historical preservation, `nightingale-api` contract prerequisites, verified SHA-256 offline LMS asset option under `SC-O06`, Hub/WhatsApp/Vademecum exclusions); and (2) the desktop clinical testing & verification strategy (oracle parity with `WHO anthro`, `CDC SAS/R`, and `CDC CDSi`; offline/reconnect/permission-revocation matrix; keyboard-first/a11y checks; and the 6 timed end-to-end clinical consultation scenarios).

**Acceptance criteria:**
- [x] Each module explicitly names its Rust owner (`clinical_records`, `appointments`, `identity`, `sync`, `accounts`), local vs. online-only behavior, and `nightingale-api` contract prerequisites.
- [x] Explicitly preserves prohibitions on desktop PostgreSQL access, clinical content in Patient Hub/WhatsApp, and automated dosing/prescribing from Vademecum.
- [x] Includes concrete oracle parity criteria, edge-case test fixtures, and the 6 timed clinical scenarios.
- [x] No empty Rust modules, SQLite migrations, or IPC stubs are created.

**Verification:**
- [x] Architecture check: verified alignment against `docs/master-plan.md`, `docs/technical-architecture.md`, and `tasks/README.md` §§94–111.
- [x] Git check: `git diff --check`.

**Evidence:** Recorded in [docs/specifications/specialty-clinical-modules.md](../../docs/specifications/specialty-clinical-modules.md) §§3–4.

**Dependencies:** C01 (drafted early under `/goal` for unified review; C01 remains `Todo` for user acceptance)

---

## T04: Record dependency-ordered Successor Implementation Roadmap

**Status:** Done

**Description:** Record in `docs/specifications/specialty-clinical-modules.md` §5 the dependency-ordered sequence of future desktop implementation slices so subsequent sessions can create and approve one slice at a time without creating premature empty `tasks/` folders or duplicating already-completed work (`P-20261206-02` clinical documents and `P-20261206-03` vademecum UI): Slice 1 (Account module activation + `C11`/`C12` contract uplift + `valid_tooth_fdi` Rust fix + core anthropometry/LMS), Slice 2 (Pediatrics module `2A–2D`), Slice 3 (Dentistry module `3A–3D`), and Slice 4 (Odontopediatría + Agenda $\leftrightarrow$ Clinical synergy + field validation + 3rd contrast specialty).

**Acceptance criteria:**
- [x] Each slice names exact prerequisites (`nightingale-api` contract export, `SC-O01`–`SC-O06` resolution, and oracle/clinical checks).
- [x] Completed and active plans (`P-20261126-01`, `P-20261206-02`, `P-20261206-03`, `P-20261123-01`, `P-20261123-02`) remain untouched.
- [x] No premature `tasks/` folders are created.

**Verification:**
- [x] Link check: verified all cross-plan and cross-repo references.
- [x] Git check: `git status --short` and `git diff --check`.

**Evidence:** Recorded in [docs/specifications/specialty-clinical-modules.md](../../docs/specifications/specialty-clinical-modules.md) §5.

**Dependencies:** T03

---

## C02: Final Documentary Alignment Review

**Status:** Done (accepted by user on 2026-12-11)

**Description:** Deliver the complete alignment summary, open decision dependencies (`SC-O01`–`SC-O06`), baseline health verification evidence, and recommended first implementation slice to the user for formal acceptance alongside `nightingale-api` `C02`.

**Verification:**
- [x] `git diff --check` passes cleanly.
- [x] `git status --short` confirms only approved planning/documentation paths changed.
- [x] User accepts `nightingale-api/P-20261206-01` `C01`–`C02` and this alignment plan's `C01`–`C02`.

**Dependencies:** T04
