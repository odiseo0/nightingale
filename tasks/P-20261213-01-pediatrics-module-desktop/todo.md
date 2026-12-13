# Task List: P-20261213-01-pediatrics-module-desktop

**Plan:** [plan.md](plan.md)
**Plan status:** Completed (T01–T07 completadas; C01–C03 aceptados el 2026-12-13)
**Updated:** 2026-12-13

**Hard prerequisite:** `nightingale-api/tasks/P-20261213-01-pediatrics-module-api` **`C03` accepted** and official `api-v1` bundle exported.

---

## T01: Import official Fase 2 `nightingale-api` contract bundle

**Status:** Done
**Description:** Import the complete exported `api-v1` bundle from `nightingale-api/P-20261213-01-pediatrics-module-api` following `docs/contracts/README.md` without hand-editing generated JSON files.
**Acceptance criteria:**
- [x] `docs/contracts/api-v1/` matches the upstream `sourceHead` and `sourceSha256` byte-for-byte.
- [x] `tests::components::sync::contract_tests` passes with all new Phase 2 schemas, routes, and batch actions.
**Verification:**
- [x] Focused tests: `cargo test --manifest-path src-tauri/Cargo.toml --workspace --locked` (`tests::components::sync::contract_tests` y `tests::components::vademecum::contract_tests` incluidos en 524 passed, 0 failed)
- [x] Broader check: `git diff --check` (0)
- [x] Manual check: verified `docs/contracts/api-v1/manifest.json` (`174 paths, 347 schemas, 128 batch actions`, `sourceSha256=09a7e19ef49578dc9a9911c39573f8588e8935fc528d3060136fe1671c821b6d`)
**Dependencies:** `nightingale-api/P-20261213-01-pediatrics-module-api` `C03` accepted
**Files likely touched:**
- `docs/contracts/api-v1/`
- `docs/contracts/README.md`
- `src-tauri/src/tests/components/sync/contract_tests.rs`
**Estimated scope:** S

---

## T02: Implement growth velocity, lane crossing, HR/RR bounds, and AAP 2017 BP (`2A`)

**Status:** Done
**Description:** Extend `clinical_records/who_lms.rs` and `analytics.rs` for offline/online growth velocity (`g/day` + neonatal physiological loss/recovery), `>=2` percentile-lane crossing signals, age-dependent HR/RR ranges, and AAP 2017 BP percentiles (`>=3` years), and render them cleanly in `ClinicalGrowthPanel.tsx` and `ClinicalPediatricVitalsPanel.tsx` under `DESIGN.md`, Laws of UX, and Modern Web Guidance.
**Acceptance criteria:**
- [x] Offline Rust calculations match the `nightingale-api` / AAP 2017 oracle within `<= 0.0001` without inventing missing points.
- [x] UI displays non-blocking informational badges/banners using `DESIGN.md` tokens, `tabular-nums`, and accessible regions.
**Verification:**
- [x] Focused tests: `aap2017_bp_sha256_growth_signals_and_pediatric_vitals_match_api_oracle` (ok) + `node --test tests/ui/*.test.mjs` (**156/156 passed**)
- [x] Broader check: `pnpm build` (`tsc && vite build`, exit 0) and `cargo clippy --workspace --all-targets --locked -- -D warnings` (0 warnings)
- [x] Manual check: verified keyboard navigation (`tabIndex={0}`, `role="region"`), table captions, `tabular-nums`, and non-color-only indicators in `ClinicalGrowthPanel.tsx` & `ClinicalPediatricVitalsPanel.tsx`
**Dependencies:** T01
**Files likely touched:**
- `src-tauri/src/components/clinical_records/who_lms.rs`
- `src-tauri/src/components/clinical_records/analytics.rs`
- `src/shared/api/clinical.ts`
- `src/features/clinical/ClinicalGrowthPanel.tsx`
- `src/features/clinical/ClinicalMeasurementsSection.tsx`
**Estimated scope:** M

---

## T03: Add migration `0020`, extended immunizations, offline `CDC CDSi` evaluator, and UI (`2B`)

**Status:** Done
**Description:** Add SQLite migration `0020_pediatric_immunizations_extended.sql`, update `clinical_records` + `sync` for CVX/manufacturer/expiration/funding_source/ESAVI/contraindication fields, implement pure Rust offline `CDC CDSi` schedule rules, and expose capture/alerts in `ClinicalBackgroundModals.tsx`, `ClinicalBackgroundSection.tsx`, and `ClinicalImmunizationSchedulePanel.tsx`.
**Acceptance criteria:**
- [x] Existing immunizations migrate cleanly (`user_version = 20`); offline Outbox mutations survive restart and pass `accepted-operations.schema.json` contract checks.
- [x] Pure Rust evaluator matches `CDC CDSi` parity cases (no catch-up restart, 28-day live spacing, rotavirus windows) and UI follows `DESIGN.md` / Modern Web Guidance form standards.
**Verification:**
- [x] Focused tests: `cdsi_catch_up_live_spacing_and_rotavirus_windows_match_api_oracle` (ok), `extended_immunization_sqlite_outbox_roundtrip_and_local_eval` (ok), `cargo test --workspace --locked` (**524 passed, 0 failed, 10 ignored** + **5/5 `core_persistence`** + **1 doc-test**)
- [x] Broader check: `node --test tests/ui/*.test.mjs` (**156/156 passed**) and `pnpm build` (exit 0)
- [x] Manual check: verified `<fieldset>`/`<legend>`, explicit `id`/`htmlFor`, `aria-invalid`, `tabular-nums`, and non-blocking vaccine interval alerts
**Dependencies:** T01
**Files likely touched:**
- `src-tauri/migrations/0020_pediatric_immunizations_extended.sql`
- `src-tauri/src/components/clinical_records/immunization_rules.rs`
- `src-tauri/src/components/clinical_records/stage_two.rs`
- `src/features/clinical/ClinicalBackgroundSection.tsx`
- `src/features/clinical/ClinicalPediatricSection.tsx`
**Estimated scope:** M

---

## C01: Review contract import, `2A` (Velocity/BP), and `2B` (Immunizations/CDSi)

**Status:** Done
**Description:** Stop for user review of Fase 2 contract import, `2A` offline/online parity, `2B` immunization rules, and UI/accessibility audit.
**Verification:**
- [x] User accepts `C01` *(Aceptado el 2026-12-13).*
**Dependencies:** T02, T03

---

## T04: Add migration `0021`, Rust domain/DAOs, Outbox, and `sync` for `2C`

**Status:** Done
**Description:** Add SQLite migration `0021_pediatric_development_and_screenings.sql` and Rust `clinical_records` + `sync` support for 4-sphere neurodevelopment evaluations (with regression red flags) and scored screenings (`M-CHAT-R/F`, `ASQ-3`, `PHQ-9A`, `EPDS`, newborn/sensory) with typed IPC commands.
**Acceptance criteria:**
- [x] Enforces account/section permissions, terminal `entered-in-error` invalidation, and `IMMEDIATE` Outbox transactions surviving restart.
- [x] Sync snapshot/delta projector installs accepted views without overwriting pending provisional intentions.
**Verification:**
- [x] Focused tests: `development_and_screenings_validate_contracts_permissions_bounds_and_sync_projection` (ok) + `cargo test --manifest-path src-tauri/Cargo.toml --workspace --locked` (**525 passed, 0 failed, 10 ignored** + **5/5 `core_persistence`** + **1 doc-test**)
- [x] Broader check: `cargo clippy --manifest-path src-tauri/Cargo.toml --workspace --all-targets --locked -- -D warnings` (0 warnings) and `cargo fmt --check` (0)
- [x] Manual check: verified IPC DTO camelCase serialization, strict `deny_unknown_fields`, and canonical `ClinicalProjector` conversion
**Dependencies:** C01
**Files likely touched:**
- `src-tauri/migrations/0021_pediatric_development_and_screenings.sql`
- `src-tauri/src/components/clinical_records/pediatric_development.rs`
- `src-tauri/src/components/clinical_records/adapters/inbound.rs`
- `src-tauri/src/components/sync/adapters/remote_models/clinical.rs`
- `src/shared/api/clinical.ts`
**Estimated scope:** M

---

## T05: Build age-contextual well-child, 4-sphere neurodevelopment, and scored screening UI (`2C`)

**Status:** Done
**Description:** Build React capture/review UI in `src/features/clinical/` for age-contextual well-child visits, 4-sphere neurodevelopment (with non-blocking regression red-flag notices), and scored screenings (`M-CHAT-R/F`, `ASQ-3`, `PHQ-9A`, `EPDS`), strictly isolated to pediatric-enabled accounts and audited against `DESIGN.md`, `DESIGN-RULES.md`, Laws of UX, and Modern Web Guidance.
**Acceptance criteria:**
- [x] Preserves read-only historical view if `pediatrics` is deactivated; denies capture cleanly when section permission is `read` or `none`.
- [x] Passes all `DESIGN.md` / Modern Web Guidance checks (`<fieldset>`/`<legend>`, `id`/`htmlFor`, `aria-invalid`, 4px type scale, zero `#fff`).
**Verification:**
- [x] Focused tests: `node --test tests/ui/*.test.mjs` (**158/158 passed**)
- [x] Broader check: `pnpm build` (`tsc && vite build`, exit 0) and `git diff --check` (0)
- [x] Manual check: verified `<fieldset>`/`<legend>`, `id`/`htmlFor`, `aria-invalid`, `role="region"`/`tabIndex={0}`, `tabular-nums`, and read-only gating when `moduleInactive`
**Dependencies:** T04
**Files likely touched:**
- `src/features/clinical/ClinicalPediatricSection.tsx`
- `src/features/clinical/ClinicalPediatricDevelopmentPanel.tsx`
- `src/features/clinical/pediatric-helpers.ts`
- `src/App.css`
- `tests/ui/clinical-pediatrics.test.mjs`
**Estimated scope:** M

---

## C02: Review `2C` (Neurodevelopment, red flags, and scored screenings)

**Status:** Done
**Description:** Stop for user review of `2C` offline persistence, sync recovery, section permissions, and UI/UX compliance.
**Verification:**
- [x] User accepts `C02` *(Aceptado el 2026-12-13).*
**Dependencies:** T05

---

## T06: Build 4-step pediatric dosing calculator and parent deliverables (`2D`)

**Status:** Done
**Description:** Add a transparent, clinician-editable 4-step weight-based dosing calculator (`mg/kg` -> `ml`, adult ceiling notice, `0.5 ml` syringe rounding, total bottles, pediatric age safety notices — strictly isolated from `vademecum`) into `clinical_documents` prescription drafts, with fixed vs. conditional medication layout and printable *safety-netting* & *anticipatory guidance* deliverables.
**Acceptance criteria:**
- [x] Clinician retains full authority to edit medication, `mg/kg`, concentration, and volume; zero automatic import from `vademecum`.
- [x] Generated print/PDF views cleanly separate fixed vs. conditional medications and pass `DESIGN.md` / accessibility checks.
**Verification:**
- [x] Focused tests: `node --test tests/ui/*.test.mjs` (`159 passed; 0 failed`, incluye `2D dosing calculator`) + `clinical_documents::domain::pediatrics_2d_tests` en `nightingale_lib` (`530 passed; 0 failed`)
- [x] Broader check: `pnpm build` (`tsc && vite build`) y aserción en `domain.rs` verificando cero acoplamiento `vademecum` en `clinical_documents` (`SC-O02`)
- [x] Manual check: aritmética 4 pasos, redondeo `0.5 ml`, aviso no bloqueante de techo adulto, cálculo de frascos, cumplimiento de `DESIGN.md`, `DESIGN-RULES.md`, Laws of UX y Modern Web Guidance (`<fieldset>`/`<legend>`, `id`/`htmlFor`, `tabular-nums`, sin `#fff`)
**Dependencies:** C02
**Files likely touched:**
- `src-tauri/src/components/clinical_documents/`
- `src/shared/api/clinical-documents.ts`
- `src/features/clinical/ClinicalDocumentsSection.tsx`
- `src/features/clinical/pediatric-dosing-helpers.ts`
- `tests/ui/clinical-pediatrics.test.mjs`
**Estimated scope:** M

---

## T07: Run pediatric scenarios, offline/permission matrix, component docs, and full quality gate

**Status:** Done
**Description:** Verify offline/restart/timeout recovery and permission revocation matrix, execute the 3 pediatric "Prueba del Consultorio" test scenarios (`specialty-clinical-modules.md` §4.4), update `docs/technical/components/{clinical-records,clinical-documents}.md`, and pass the full quality gate.
**Acceptance criteria:**
- [x] All 3 pediatric end-to-end test scenarios pass without duplicate operations after simulated offline -> restart -> timeout -> reconnect (`pediatrics_e2e_tests.rs`).
- [x] `pnpm quality` (`nightingale_lib` 530 passed, `core_persistence` 5 passed, `Doc-tests` 1 passed), `node --test tests/ui/*.test.mjs` (159 passed), `pnpm build:desktop` (`target\debug\nightingale.exe`), and `git diff --check` pass with 0 failures and 0 warnings.
**Verification:**
- [x] Focused tests: `node --test tests/ui/*.test.mjs` (`159 passed; 0 failed`) y `cargo test --workspace --locked` (`530` + `5` + `1` passed; 0 failed; 10 ignored)
- [x] Broader check: `pnpm quality`, `pnpm build:desktop` y `git diff --check` (código de salida 0)
- [x] Manual check: revisados `docs/technical/components/clinical-records.md` y `docs/technical/components/clinical-documents.md` con evidencia de los 3 escenarios E2E
**Dependencies:** T06
**Files likely touched:**
- `src-tauri/src/tests/components/clinical_records/`
- `docs/technical/components/clinical-records.md`
- `docs/technical/components/clinical-documents.md`
- `tasks/P-20261213-01-pediatrics-module-desktop/todo.md`
**Estimated scope:** M

---

## C03: Final Fase 2 Desktop Acceptance Review

**Status:** Done
**Description:** Present complete Fase 2 Desktop verification evidence for user acceptance before starting Fase 3 (Dentistry).
**Verification:**
- [x] User accepts `C03`. *(Aceptado el 2026-12-13.)*
**Dependencies:** T07
