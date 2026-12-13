# Task List: P-20261211-01-desktop-specialty-foundation

**Plan:** [plan.md](plan.md)
**Plan status:** Completed (T01–T08 completadas; C01–C03 aceptados por el usuario; C03 el 2026-12-13)
**Updated:** 2026-12-13

**Hard prerequisite:** `nightingale-api/tasks/P-20261211-01-specialty-core-foundation` **`C03` accepted** (2026-12-12) and official contract exported.

---

## T01: Import official Fase 1 `nightingale-api` contract bundle

**Status:** Done
**Description:** Import the complete exported `api-v1` bundle from `nightingale-api/P-20261211-01-specialty-core-foundation` following `docs/contracts/README.md` without hand-editing any generated JSON file.
**Acceptance criteria:**
- [x] `docs/contracts/api-v1/` matches the exported `sourceHead` (`7ede8abf138814947ebdb6617daf830429373b1d`) and `sourceSha256` (`a3300d3530620709fe275b762bfdbc232f51d1d1d9b25043b9110651b4cb6b1f`) byte-for-byte.
**Verification:**
- [x] `cargo test --manifest-path src-tauri/Cargo.toml --workspace --locked tests::components::sync::contract_tests` (**16/16 ok** in `0.37s`) and `git diff --check`.
**Dependencies:** `nightingale-api/P-20261211-01` `C03` accepted

---

## T02: Fix `valid_tooth_fdi` primary-tooth parity in Rust

**Status:** Done
**Description:** Update `valid_tooth_fdi` in `src-tauri/src/components/clinical_records/dentistry.rs` so primary quadrants `5..=8` allow only teeth `1..=5` (matching API `_valid_fdi`), and add unit/regression tests in `dentistry_tests.rs`.
**Acceptance criteria:**
- [x] Rejects invalid primary codes (`56`–`88`) locally with `VALIDATION_ERROR` while keeping `11`–`48` and `51`–`85` valid.
**Verification:**
- [x] `cargo test --manifest-path src-tauri/Cargo.toml --workspace --locked tests::components::clinical_records::dentistry_tests` (**5/5 ok** in `0.64s`).
**Dependencies:** T01

---

## T03: Implement per-account specialty module activation (`0018`, Rust, IPC, Settings, ClinicalRecordPage)

**Status:** Done
**Description:** Add SQLite migration `0018_account_specialty_modules.sql`, extend `account` (`domain.rs`, `application.rs`, `adapters/`) and `sync` projections, expose typed IPC in `src/shared/api/account.ts`, add Settings UI in `src/features/settings/`, and scope `ClinicalRecordPage.tsx` / navigation to enabled account modules while preserving read-only historical views when deactivated.
**Acceptance criteria:**
- [x] Dentist account sees Dentistry without Pediatrics; pediatrician account sees Pediatrics without Dentistry; Odontopediatría composes both.
- [x] Deactivating a module hides active capture while keeping historical records readable offline and after restart.
**Verification:**
- [x] `platform::sqlite` (**25/25 ok**, `1.09s`), `tests::components::account` (**12/12 ok**, `0.40s`), `components::account` (**22/22 ok**, `0.67s`), `node --test tests/ui/clinical-record.test.mjs` (**5/5 ok**), `pnpm build` (`tsc && vite build` in `24.63s`).
**Dependencies:** T01

---

## C01: Review contract import, FDI parity fix, and per-account module isolation

**Status:** Done
**Description:** Stop for user review of contract import, `valid_tooth_fdi` parity, and dentist-only vs. pediatrician-only vs. combined UI isolation.
**Verification:**
- [x] User accepts C01. (Aceptado 2026-12-12 al autorizar continuar con el plan.)
**Dependencies:** T02, T03

---

## T04: Extend Rust/SQLite `clinical_records` and `sync` (`0019`)

**Status:** Done
**Description:** Add SQLite migration `0019_pediatric_measurements_and_perinatal.sql` and update `clinical_records` + `sync` for `length`, `height`, `head_circumference`, `respiratory_rate`, perinatal fields (`gestational_age_weeks`, `gestational_age_days`, `birth_weight_g`), and `specialty="pediatrics"`.
**Acceptance criteria:**
- [x] Existing Stage 1–3 records and 5 measurement kinds remain backward-compatible; Outbox mutations survive restart and recover idempotently.
**Verification:**
- [x] `cargo test --manifest-path src-tauri/Cargo.toml --workspace --locked tests::components::clinical_records` (**70/70 ok** in `3.12s`), `platform::sqlite` (**25/25 ok** in `0.90s`), `tests::components::sync::contract_tests` (**16/16 ok** in `0.21s`).
**Dependencies:** C01

---

## T05: Update TypeScript clients and React capture UI

**Status:** Done
**Description:** Update `src/shared/api/clinical.ts`, `src/features/clinical/visit-helpers.ts`, `ClinicalMeasurementModals.tsx`, `ClinicalMeasurementsSection.tsx`, `ClinicalEditorPage.tsx`, and `specialty-helpers.ts` (`"pediatrics"` in `SPECIALTY_NAME_LABELS`) for the new measurements, perinatal profile, and pediatric templates.
**Acceptance criteria:**
- [x] Measurements and perinatal fields validate cleanly, preserve form state on error, and respect section permissions.
**Verification:**
- [x] `pnpm build` (`tsc && vite build` in `7.35s`, 0 errors) and `node --test tests/ui/clinical-pediatrics.test.mjs tests/ui/clinical-record.test.mjs` (**8/8 ok**).
**Dependencies:** T04

---

## T06: Update `pediatric-helpers.ts` and `ClinicalGrowthPanel.tsx` (5 views + `cm` X-axis + SHA-256 LMS)

**Status:** Done
**Description:** Add `head_circumference_for_age` (5 growth tabs), fix `weight_for_length` X-axis to length (`cm`) instead of `"Edad (meses)"`, render `usesCorrectedAge` and `0.7 cm` transition indicators, and integrate verified SHA-256 offline LMS evaluation if approved under `D32` (`SC-O06`).
**Acceptance criteria:**
- [x] All 5 indicators render accessible charts and tables with accurate units/axes; offline behavior matches `D32` (`SC-O06`).
**Verification:**
- [x] `components::clinical_records::who_lms` (**2/2 ok** in `0.09s`), `tests/ui/clinical-pediatrics.test.mjs` + `tests/ui/clinical-record.test.mjs` (**8/8 ok**).
**Dependencies:** T05

---

## C02: Review pediatric measurements, perinatal profile, and 5 growth views

**Status:** Done
**Description:** Stop for user review of pediatric measurements, perinatal corrected age, and all 5 growth views (online + offline).
**Verification:**
- [x] User accepts C02. (Aceptado 2026-12-13 tras auditoría y ajustes de `DESIGN.md`, `DESIGN-RULES.md`, Laws of UX y Modern Web Guidance.)
**Dependencies:** T06

---

## T07: Resolve 3 pre-existing UI test regressions

**Status:** Done
**Description:** Diagnose and fix the 3 pre-existing `node --test tests/ui/*.test.mjs` failures observed during Fase 0 (`clinical-product.test.mjs` permission test, `navigation.test.mjs` `.modal::backdrop`, and `settings-admin.test.mjs` `T41`).
**Acceptance criteria:**
- [x] `node --test tests/ui/*.test.mjs` passes 100% with zero skipped assertions.
**Verification:**
- [x] `node --test tests/ui/*.test.mjs` (**156/156 ok**, `0 failed`, `0 skipped` in `2538.05ms`).
**Dependencies:** C02

---

## T08: Run full quality gate and update component documentation

**Status:** Done
**Description:** Run `pnpm quality`, `cargo test --workspace --locked`, `node --test tests/ui/*.test.mjs`, `pnpm build:desktop`, and `git diff --check`; update `docs/technical/components/clinical-records.md` and `docs/technical/components/account.md`.
**Acceptance criteria:**
- [x] All checks pass without warnings or relaxed assertions; component docs reflect implemented Fase 1 state.
**Verification:**
- [x] `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets --locked -- -D warnings`, `cargo test --workspace --locked` (**520 passed; 0 failed; 10 ignored** en `nightingale_lib` + **5/5 ok** en `core_persistence` + **1/1 ok** doc-test), `node --test tests/ui/*.test.mjs` (**156/156 ok**), `pnpm build:desktop` (`target\debug\nightingale.exe`), `git diff --check` (0).
**Dependencies:** T07

---

## C03: Final Fase 1 Desktop Acceptance Review

**Status:** Done
**Description:** Deliver complete Fase 1 desktop verification evidence for user acceptance before starting Fase 2 (Pediatrics) or Fase 3 (Dentistry).
**Verification:**
- [x] User accepts C03. (Aceptado 2026-12-13.)
**Dependencies:** T08
