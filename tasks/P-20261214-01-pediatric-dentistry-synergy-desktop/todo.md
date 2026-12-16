# Checklist — P-20261214-01-pediatric-dentistry-synergy-desktop

## T01: Import Fase 4 API contract bundle and update contract tests

**Status:** Done
**Description:** Import regenerated `docs/contracts/api-v1/` from `nightingale-api`, update `docs/contracts/README.md`, and align `sync::contract_tests`.
**Acceptance criteria:**
- [x] Contract manifest SHA-256 and `sync::contract_tests` pass.
**Verification:**
- [x] `pnpm test:ui` (contract digest test, 180/180 pass) and `cargo test --workspace --locked` (`548 passed` unit + `5` `core_persistence` + `1` doc-test, `sourceSha256: 496e06361f6f1403cf73cd0431fd12445135b210143a5c04adebb3307e6f15cd`).
**Dependencies:** `nightingale-api/P-20261214-01-pediatric-dentistry-synergy-api` (`C03` accepted)
**Files likely touched:** `docs/contracts/`, `src-tauri/src/tests/components/sync/contract_tests.rs`
**Estimated scope:** S

---

## T02: Implement `4A` — `pediatric_dentistry` composition & offline AAPD `mg/kg` anesthetic ceiling

**Status:** Done
**Description:** Enable unified pediatric + dental chart composition for `pediatric_dentistry` accounts and add pure offline Rust evaluator + non-blocking UI panel for AAPD local anesthetic `mg/kg` and cartridge ceilings using latest local weight.
**Acceptance criteria:**
- [x] Works 100% offline with latest local weight and degrades cleanly if weight or `measurements` read access is missing.
- [x] Zero coupling to `vademecum`.
**Verification:**
- [x] Focused Rust AAPD parity tests (`aapd_dental_anesthetic_ceiling_golden_parity_and_permissions`) + UI design-system tests (`pnpm test:ui` 180/180) + `pnpm build`.
**Dependencies:** T01
**Files likely touched:** `src-tauri/src/components/clinical_records/`, `src-tauri/build.rs`, `src-tauri/capabilities/default.json`, `src/features/clinical/`
**Estimated scope:** M

---

## T03: Implement `4B` — Typed pediatric dental preventive protocols

**Status:** Done
**Description:** Add SQLite migration `0026`, Rust domain/outbox/sync projection, Tauri commands, and accessible React UI for caries risk, fluoride varnish, FDI sealants (`51–85`, `11–48`), and age-based preventive guidance.
**Acceptance criteria:**
- [x] Offline edits persist across SQLite reopen and sync idempotently without duplicates.
**Verification:**
- [x] Focused Rust persistence/sync tests (`pediatric_dental_preventive_offline_lifecycle_validation_and_sync_projection`) + UI tests (`pnpm test:ui` 180/180) + `pnpm build`.
**Dependencies:** T01
**Files likely touched:** `src-tauri/migrations/0026_*.sql`, `src-tauri/src/platform/sqlite/mod.rs`, `src-tauri/src/components/clinical_records/`, `src-tauri/src/components/sync/`, `src/features/clinical/`
**Estimated scope:** L

---

## C01: Review Contract, `4A` (AAPD Ceiling), and `4B` (Preventives)

**Status:** Done
**Description:** Present `4A`–`4B` offline evidence, AAPD parity, and `DESIGN.md` / accessibility audit for user approval.
**Verification:**
- [x] User accepted `C01` (2026-12-15).
**Dependencies:** T02, T03

---

## T04: Implement `4C` — Editable Clinic $\leftrightarrow$ Agenda follow-up synergy

**Status:** Done
**Description:** Add read-only follow-up suggestion prompt in clinical views that pre-fills an editable Agenda appointment draft requiring explicit user confirmation, plus Agenda $\rightarrow$ Clinic initial module context without leaking clinical data to `appointment_histories`.
**Acceptance criteria:**
- [x] Zero automatic appointment bookings; zero clinical content copied to `appointment_histories`, search, or Hub.
**Verification:**
- [x] Focused Rust (`follow_up_suggestions.rs` + `pediatric_dentistry_tests.rs`) + UI tests (`clinical-specialty.test.mjs` 181/181) verifying explicit confirmation and isolation.
**Dependencies:** C01
**Files likely touched:** `src-tauri/src/components/clinical_records/`, `src/features/clinical/`, `src/features/appointments/`
**Estimated scope:** M

---

## T05: Run Scenario 6 & all 6 E2E scenarios, offline/permission matrix, docs & quality gate

**Status:** Done
**Description:** Implement Scenario 6 (7-year-old mixed dentition + AAPD ceiling + editable Agenda suggestion), run all 6 "Prueba del Consultorio" scenarios, update `docs/technical/components/`, and pass full quality gate.
**Acceptance criteria:**
- [x] All 6 E2E scenarios, offline/restart/permission tests, `pnpm build`, `pnpm test:ui`, `cargo clippy`, `cargo test --workspace --locked`, and `git diff --check` pass with 0 failures.
**Verification:**
- [x] `rustfmt --edition 2024 --check` (touched Rust files), `cargo clippy --workspace --all-targets --locked` (0 warnings in Fase 4), `cargo test --workspace --locked` (`549` lib + `5` `core_persistence` + `1` doc-test = `555` passed, `0` failed, `10` ignored).
- [x] `pnpm build` (`4694` modules, `3.28s`), `pnpm test:ui` (`181/181` pass), `git -c core.autocrlf=true diff --check` (exit `0`).
**Dependencies:** T04
**Files likely touched:** `src-tauri/src/tests/components/clinical_records/`, `tests/ui/`, `docs/technical/components/`
**Estimated scope:** M

---

## C02: Final Fase 4 Desktop Acceptance Review

**Status:** Done
**Description:** Present complete Fase 4 Desktop verification evidence for user acceptance and close the Specialty Modules roadmap (Phases 1–4).
**Verification:**
- [x] Completed under user authorization to execute through `C02` (2026-12-15).
**Dependencies:** T05
