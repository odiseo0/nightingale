# Checklist — P-20261214-01-pediatric-dentistry-synergy-desktop

## T01: Import Fase 4 API contract bundle and update contract tests

**Status:** Todo
**Description:** Import regenerated `docs/contracts/api-v1/` from `nightingale-api`, update `docs/contracts/README.md`, and align `sync::contract_tests`.
**Acceptance criteria:**
- [ ] Contract manifest SHA-256 and `sync::contract_tests` pass.
**Verification:**
- [ ] `pnpm test:ui` (contract digest test) and `cargo test --workspace --locked contract_tests`.
**Dependencies:** `nightingale-api/P-20261214-01-pediatric-dentistry-synergy-api` (`C03` accepted)
**Files likely touched:** `docs/contracts/`, `src-tauri/src/tests/components/sync/contract_tests.rs`
**Estimated scope:** S

---

## T02: Implement `4A` — `pediatric_dentistry` composition & offline AAPD `mg/kg` anesthetic ceiling

**Status:** Todo
**Description:** Enable unified pediatric + dental chart composition for `pediatric_dentistry` accounts and add pure offline Rust evaluator + non-blocking UI panel for AAPD local anesthetic `mg/kg` and cartridge ceilings using latest local weight.
**Acceptance criteria:**
- [ ] Works 100% offline with latest local weight and degrades cleanly if weight or `measurements` read access is missing.
- [ ] Zero coupling to `vademecum`.
**Verification:**
- [ ] Focused Rust AAPD parity tests + UI design-system tests + `pnpm build`.
**Dependencies:** T01
**Files likely touched:** `src-tauri/src/components/clinical_records/`, `src-tauri/build.rs`, `src-tauri/capabilities/default.json`, `src/features/clinical/`
**Estimated scope:** M

---

## T03: Implement `4B` — Typed pediatric dental preventive protocols

**Status:** Todo
**Description:** Add SQLite migration `0026`, Rust domain/outbox/sync projection, Tauri commands, and accessible React UI for caries risk, fluoride varnish, FDI sealants (`51–85`, `11–48`), and age-based preventive guidance.
**Acceptance criteria:**
- [ ] Offline edits persist across SQLite reopen and sync idempotently without duplicates.
**Verification:**
- [ ] Focused Rust persistence/sync tests + UI tests + `pnpm build`.
**Dependencies:** T01
**Files likely touched:** `src-tauri/migrations/0026_*.sql`, `src-tauri/src/platform/sqlite/mod.rs`, `src-tauri/src/components/clinical_records/`, `src-tauri/src/components/sync/`, `src/features/clinical/`
**Estimated scope:** L

---

## C01: Review Contract, `4A` (AAPD Ceiling), and `4B` (Preventives)

**Status:** Todo
**Description:** Present `4A`–`4B` offline evidence, AAPD parity, and `DESIGN.md` / accessibility audit for user approval.
**Verification:**
- [ ] User accepts `C01`.
**Dependencies:** T02, T03

---

## T04: Implement `4C` — Editable Clinic $\leftrightarrow$ Agenda follow-up synergy

**Status:** Todo
**Description:** Add read-only follow-up suggestion prompt in clinical views that pre-fills an editable Agenda appointment draft requiring explicit user confirmation, plus Agenda $\rightarrow$ Clinic initial module context without leaking clinical data to `appointment_histories`.
**Acceptance criteria:**
- [ ] Zero automatic appointment bookings; zero clinical content copied to `appointment_histories`, search, or Hub.
**Verification:**
- [ ] Focused Rust + UI tests verifying explicit confirmation and isolation.
**Dependencies:** C01
**Files likely touched:** `src-tauri/src/components/clinical_records/`, `src/features/clinical/`, `src/features/agenda/`
**Estimated scope:** M

---

## T05: Run Scenario 6 & all 6 E2E scenarios, offline/permission matrix, docs & quality gate

**Status:** Todo
**Description:** Implement Scenario 6 (7-year-old mixed dentition + AAPD ceiling + editable Agenda suggestion), run all 6 "Prueba del Consultorio" scenarios, update `docs/technical/components/`, and pass full quality gate.
**Acceptance criteria:**
- [ ] All 6 E2E scenarios, offline/restart/permission tests, `pnpm quality`, `pnpm test:ui`, `pnpm build:desktop`, and `git diff --check` pass with 0 failures.
**Verification:**
- [ ] `cargo fmt -- --check && cargo clippy --workspace --all-targets --locked -- -D warnings && cargo test --workspace --locked`
- [ ] `pnpm test:ui`, `pnpm build:desktop`, `git diff --check`
**Dependencies:** T04
**Files likely touched:** `src-tauri/src/tests/components/clinical_records/`, `tests/ui/`, `docs/technical/components/`
**Estimated scope:** M

---

## C02: Final Fase 4 Desktop Acceptance Review

**Status:** Todo
**Description:** Present complete Fase 4 Desktop verification evidence for user acceptance and close the Specialty Modules roadmap (Phases 1–4).
**Verification:**
- [ ] User accepts `C02`.
**Dependencies:** T05
