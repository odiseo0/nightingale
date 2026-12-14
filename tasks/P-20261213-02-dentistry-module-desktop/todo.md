# P-20261213-02-dentistry-module-desktop: Task Checklist

**Plan:** [plan.md](plan.md)
**Plan status:** In progress
**Last updated:** 2026-12-14

---

## T01: Import Fase 3 API contract bundle and update `sync::contract_tests`

**Status:** Done
**Description:** Copy the officially exported Fase 3 contract bundle from `nightingale-api` into `docs/contracts/api-v1/` per `docs/contracts/README.md`, and update Rust contract schema/action parity tests.
**Acceptance criteria:**
- [x] `docs/contracts/api-v1/manifest.json` matches the Fase 3 export SHA (`588d70f2d531d2e29c7928e2a0d4a4fa8687015ec4eed1a5dbc1e13c8b7ec311`, `185 paths, 367 schemas, 139 actions`) and `cargo test sync::contract_tests` passes.
**Verification:**
- [x] Focused tests: `cargo test --manifest-path src-tauri/Cargo.toml --workspace --locked` (535/535 lib + 5/5 core_persistence + 1/1 doc-test)
- [x] Broader check: `git diff --check` (exit 0) & `pnpm test:ui` SHA-256 digest check (167/167 ok)
**Dependencies:** `nightingale-api/P-20261213-02-dentistry-module-api` `C03` accepted
**Files likely touched:**
- `docs/contracts/api-v1/`
- `src-tauri/src/tests/components/sync/contract_tests.rs`
**Estimated scope:** S

---

## T02: Implement `3A` 3-layer odontogram and mixed dentition (`Rust + SQLite + UI`)

**Status:** Done
**Description:** Add SQLite migration, Rust domain/Outbox/`sync`, and React keyboard-first 3-layer odontogram (`preexisting` immutable, `active_finding`, `performed_treatment`) supporting simultaneous mixed dentition (`11–48` + `51–85`).
**Acceptance criteria:**
- [x] `preexisting` entries cannot be mutated post-creation; keyboard navigation covers all FDI teeth and surfaces cleanly.
**Verification:**
- [x] Focused tests: `dentistry_tests` + `tests/ui/clinical-specialty.test.mjs` (167/167 UI tests ok)
- [x] Broader check: `pnpm build` (exit 0) and `DESIGN.md` / keyboard / Modern Web Guidance audit
**Dependencies:** T01
**Files likely touched:**
- `src-tauri/migrations/`
- `src-tauri/src/components/clinical_records/`
- `src/features/clinical/ClinicalDentalSection.tsx`
- `src/App.css`
**Estimated scope:** L

---

## T03: Implement `3B` 6-point periodontogram with offline NIC/BOP (`Rust + SQLite + UI`)

**Status:** Done
**Description:** Add SQLite migration, Rust typed periodontogram + deterministic `NIC = probing + recession` & `% BOP` calculation, `sync` projection, and keyboard-first 6-site auto-advance periodontogram UI with longitudinal comparison.
**Acceptance criteria:**
- [x] Negative gingival margin/coronal overgrowth computes `NIC` accurately; entire periodontogram grid can be entered via keyboard alone.
**Verification:**
- [x] Focused tests: Rust `periodontogram_tests` + `tests/ui/clinical-specialty.test.mjs`
- [x] Broader check: `pnpm build` (exit 0)
**Dependencies:** T01
**Files likely touched:**
- `src-tauri/migrations/`
- `src-tauri/src/components/clinical_records/`
- `src/features/clinical/`
- `src/App.css`
**Estimated scope:** L

---

## C01: Review Contract, `3A` (Odontogram), and `3B` (Periodontogram)

**Status:** Done
**Description:** Present `T01–T03` parity, keyboard ergonomics, and `DESIGN.md` / Laws of UX / Modern Web Guidance audit for user acceptance.
**Verification:**
- [x] User accepts `C01` *(Accepted 2026-12-14).*
**Dependencies:** T02, T03

---

## T04: Implement `3C` 5 biological phases, `Plan A/B/C`, and provisionals (`Rust + SQLite + UI`)

**Status:** Done
**Description:** Add SQLite migration, Rust `care_plans` extension, `sync` projection, and React UI for 5 biological phases, alternative clinical comparison (`Plan A/B/C` chosen vs. discarded, zero pricing), and overdue provisional tracking.
**Acceptance criteria:**
- [x] Zero billing/pricing fields exist in `care_plans` UI/domain; overdue provisional treatments trigger non-blocking clinical cues.
**Verification:**
- [x] Focused tests: Rust `care_tests` (`dental_care_plans_3c_phases_plan_abc_provisionals_and_zero_finances`) + `tests/ui/clinical-care.test.mjs`
- [x] Broader check: `pnpm build` (exit 0) and `cargo test --workspace --locked` (537/537 lib + 5/5 core_persistence)
**Dependencies:** C01
**Files likely touched:**
- `src-tauri/migrations/`
- `src-tauri/src/components/clinical_records/`
- `src/features/clinical/`
**Estimated scope:** M

---

## T05: Implement `3D` part 1 — Session technical evolution and dental lab tracking

**Status:** Done
**Description:** Add SQLite migration, Rust domain/DAO/Outbox/`sync`, and React UI for branch-specific dental session technical notes and external dental lab orders/stages.
**Acceptance criteria:**
- [x] Offline capture persists across app restart and syncs idempotently without touching `appointment_histories`.
**Verification:**
- [x] Focused tests: Rust `dental_sessions_tests` + `tests/ui/clinical-specialty.test.mjs`
- [x] Broader check: `pnpm build` (exit 0) and `git diff --check` (exit 0)
**Dependencies:** T04
**Files likely touched:**
- `src-tauri/migrations/`
- `src-tauri/src/components/clinical_records/`
- `src/features/clinical/`
**Estimated scope:** L

---

## C02: Review `3C` and `3D` Part 1 (Offline, Sync, and UI Audit)

**Status:** Done
**Description:** Present `T04–T05` offline/Outbox evidence and `DESIGN.md` / accessibility audit for user acceptance.
**Verification:**
- [x] User accepts `C02` (2026-12-14).
**Dependencies:** T04, T05

---

## T06: Implement `3D` part 2 — Typed dental imaging, `CON` consents, and systemic cross-check

**Status:** Done
**Description:** Extend desktop `diagnostic_results` with typed dental imaging metadata (`imaging_modality`, `teeth_fdi`), extend `clinical_documents` with `informed_consent` (`CON` private PDF), and add local non-blocking systemic cross-check alert banner in dental surgery/prescription flows.
**Acceptance criteria:**
- [x] Systemic cross-check surfaces allergies, anticoagulants, bisphosphonates, pregnancy, hypertension, diabetes, and ketorolac 3–5d ceiling without blocking clinician authority.
**Verification:**
- [x] Focused tests: Rust imaging/`CON`/systemic tests + UI tests
- [x] Broader check: `pnpm build`
**Dependencies:** C02
**Files likely touched:**
- `src-tauri/migrations/`
- `src-tauri/src/components/clinical_records/`
- `src-tauri/src/components/clinical_documents/`
- `src/features/clinical/`
**Estimated scope:** L

---

## T07: Run dental E2E scenarios (4 & 5), offline/permission matrix, docs, and full quality gate

**Status:** Done
**Description:** Implement and run Scenarios 4 & 5 ("Prueba del Consultorio", `specialty-clinical-modules.md` §4.4), offline/restart/module-deactivation/permission matrix, keyboard/a11y checks, update `docs/technical/components/{clinical-records,clinical-documents}.md`, and pass full quality gate.
**Acceptance criteria:**
- [x] Scenarios 4 & 5 and offline/restart/permission tests pass with 0 duplicate operations.
- [x] `pnpm quality`, `node --test tests/ui/*.test.mjs`, `pnpm build:desktop`, and `git diff --check` pass with 0 failures and 0 warnings.
**Verification:**
- [x] Focused tests: `node --test tests/ui/*.test.mjs` and `cargo test --workspace --locked`
- [x] Broader check: `pnpm quality`, `pnpm build:desktop`, and `git diff --check`
**Dependencies:** T06
**Files likely touched:**
- `src-tauri/src/tests/components/clinical_records/`
- `docs/technical/components/clinical-records.md`
- `docs/technical/components/clinical-documents.md`
**Estimated scope:** M

---

## C03: Final Fase 3 Desktop Acceptance Review

**Status:** Done
**Description:** Present complete Fase 3 Desktop verification evidence for user acceptance before starting Fase 4 (Odontopediatría & Agenda ↔ Clínica synergy).
**Verification:**
- [x] User accepts `C03` (2026-12-14).
**Dependencies:** T07
