# Task List: P-20261206-01-clinical-research-alignment

**Plan:** [plan.md](plan.md)  
**Plan status:** Draft  
**Updated:** 2026-12-06

## T01: Map NotebookLM clinical capabilities against Open Design and desktop-api-v1.3

**Status:** Todo

**Description:** Produce a structured gap and alignment matrix comparing every item in the NotebookLM research (Pediatrics Blocks 1–4, Dentistry Blocks 1–4, 3 Additional Ideas, 4 Deepening Lines, Agenda–Clinical synergy) against `P-20261126-01-open-design-desktop`, `c01-contract-differences.md`, and `docs/specifications/desktop-api-v1.3.md`, clearly separating active `C11`/`C12` blockers from post-Open-Design future backlog.

**Acceptance criteria:**
- [ ] Active `C11`/`C12` contract blockers (including `valid_tooth_fdi` 1..=5 temporal parity in `dentistry.rs`) are traced cleanly without altering `P-20261126-01` task definitions.
- [ ] All post-Open-Design capabilities, the 3 Additional Ideas, and the 4 Deepening Lines are listed with their owning repository (`nightingale-api` vs. `nightingale`).
- [ ] No source code, SQLite migration, or generated contract file is modified.

**Verification:**
- [ ] Focused check: verify all cited paths in `docs/` and `tasks/` exist.
- [ ] Git check: `git status --short` shows documentation/planning changes only.
- [ ] Manual check: confirm zero overlap or task renumbering in `P-20261126-01-open-design-desktop`.

**Dependencies:** None

---

## T02: Record future clinical UX surfaces in `docs/design-master-plan.md`

**Status:** Todo

**Description:** Add a dedicated future-scope section to `docs/design-master-plan.md`, strictly labeled `Propuesta UX` and `Pendiente`, capturing the visual surfaces from the research that are outside Open Design v2 (3-layer odontogram, 6-point periodontogram, 5-phase + Plan A/B/C alternatives view, session/lab traceability, systemic cross-check panel, neurodevelopment milestones/questionnaires, corrected gestational age, assisted dosing UI, printable deliverables, sub-specialties, odontopediatría, and Agenda–Clinical suggestion prompts).

**Acceptance criteria:**
- [ ] Every added entry carries explicit `Propuesta UX` / `Pendiente` provenance per `docs/design-master-plan.md` §2.
- [ ] Explicitly states that Open Design v2 precedence for `P-20261126-01` remains unchanged and no design/UI work is authorized by the note.
- [ ] Preserves existing Spanish typography, sync-invisibility, and Hub/Vademecum boundary rules.

**Verification:**
- [ ] Formatting check: `git diff --check`.
- [ ] Link check: verify all relative markdown links in `docs/design-master-plan.md`.
- [ ] Manual check: confirm no conflict with `P-20261126-01-open-design-desktop/plan.md`.

**Dependencies:** T01

---

## C01: UX Scope and Open Design Non-Interference Review

**Status:** Todo

**Description:** Pause after T02 for user review of the alignment matrix and `docs/design-master-plan.md` additions before documenting native/offline architecture checks and future `Draft` plans.

**Verification:**
- [ ] Manual check: user confirms `Propuesta UX` / `Pendiente` boundaries and non-interference with `P-20261126-01`.

**Dependencies:** T02

---

## T03: Document local-first, offline, and sync architecture checks per future block

**Status:** Todo

**Description:** Document the required `tasks/README.md` architecture checks (component owner, Rust use case, SQLite local state, offline guarantees, sync/contract dependency on `nightingale-api`, and Hub/Vademecum exclusions) for each future clinical block identified in T01–T02.

**Acceptance criteria:**
- [ ] Each future block explicitly names its Rust owner (`clinical_records`, `appointments`, `identity`, `sync`), local vs. online-only behavior, and `nightingale-api` contract prerequisites.
- [ ] Explicitly preserves the prohibitions on PostgreSQL access from desktop, clinical content in Patient Hub/WhatsApp, and Vademecum clinical inference.
- [ ] No empty Rust modules, SQLite migrations, or IPC stubs are created.

**Verification:**
- [ ] Architecture check: verify alignment against `docs/master-plan.md`, `docs/technical-architecture.md`, and `tasks/README.md` §§94–111.
- [ ] Git check: `git diff --check`.

**Dependencies:** C01

---

## T04: Prepare dependency-ordered `Draft` successor plan references

**Status:** Todo

**Description:** Record the dependency-ordered sequence of future implementation plans (post-API `C11`/`C12` uplift consumer, desktop clinical-documents consumer after `nightingale-api/P-20261117-04`, and Advanced Pediatrics / Dentistry / Cross-Specialty expansion plans) so future sessions can pick up any approved slice cleanly without reopening completed or active plans.

**Acceptance criteria:**
- [ ] Each future slice names exact prerequisites (`nightingale-api` contract export, `Oxx`/`SC-Oxx` decision closure, or `P-20261126-01` checkpoint).
- [ ] Active plans (`P-20261126-01`, `P-20261123-01`, `P-20261123-02`) remain untouched.
- [ ] All generated `Draft` artifacts follow `tasks/README.md` naming and status rules.

**Verification:**
- [ ] Link check: verify all cross-plan and cross-repo references.
- [ ] Git check: `git status --short` and `git diff --check`.

**Dependencies:** T03

---

## C02: Final Documentary Alignment Review

**Status:** Todo

**Description:** Run final link and formatting checks across modified documentation/planning files and deliver the complete alignment summary, open decision dependencies, and next recommended steps to the user.

**Verification:**
- [ ] `git diff --check` passes cleanly.
- [ ] `git status --short` confirms only approved planning/documentation paths changed.
- [ ] User reviews and decides whether to approve either documentary plan for execution.

**Dependencies:** T04
