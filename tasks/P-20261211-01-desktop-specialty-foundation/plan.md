# P-20261211-01-desktop-specialty-foundation: Account Specialty Modules, C11/C12 Parity, and Core Anthropometry (Fase 1)

**Status:** Completed (T01–T08 completadas; C01–C03 aceptados por el usuario; C03 el 2026-12-13)
**Created:** 2026-12-11
**Updated:** 2026-12-13
**Task list:** [todo.md](todo.md)

## Overview

Consume the official Fase 1 contract export from [P-20261211-01-specialty-core-foundation](file:///C:/Users/Pedro/Documents/GitHub/nightingale-api/tasks/P-20261211-01-specialty-core-foundation/plan.md) (`nightingale-api`), implement per-account specialty module activation and UI isolation (dentist vs. pediatrician vs. combined Odontopediatría), fix the verified Rust FDI primary-tooth parity bug, add the new pediatric measurements + perinatal profile + 5 growth views (fixing the `weight_for_length` X-axis bug), and resolve the 3 pre-existing UI test regressions observed during Fase 0.

**Hard prerequisite:** `nightingale-api/tasks/P-20261211-01-specialty-core-foundation` **`C03` accepted** and official contract bundle exported (except `T02` Rust FDI fix and `T07` pre-existing UI test diagnosis if explicitly authorized early, kept ordered after `T01` by default).

## Source of Truth

- [AGENTS.md](../../AGENTS.md) and [tasks/README.md](../README.md) (architecture checks §§94–111).
- [docs/specifications/specialty-clinical-modules.md](../../docs/specifications/specialty-clinical-modules.md) (Fase 0 specification, Slice 1).
- [docs/design-master-plan.md](../../docs/design-master-plan.md) (§35 `Propuesta UX · Pendiente`, Open Design precedence).
- [docs/contracts/README.md](../../docs/contracts/README.md) (contract import runbook) and [pinned API contract](../../docs/contracts/api-v1/nightingale-api.md).
- Upstream plan [P-20261211-01-specialty-core-foundation](file:///C:/Users/Pedro/Documents/GitHub/nightingale-api/tasks/P-20261211-01-specialty-core-foundation/plan.md).

## Architecture Checks (`tasks/README.md` §§94–111)

- **Component owners & public interfaces:**
  - `account` (`src-tauri/src/components/account/`): `AccountView`, `get_account_view`, typed Tauri IPC for reading/updating enabled specialty modules (`pediatrics`, `dentistry`, and sub-specialties) with `expectedVersion`.
  - `identity` (`src-tauri/src/components/identity/`): session/account scope refresh without inferring modules from roles.
  - `clinical_records` (`src-tauri/src/components/clinical_records/`): `dentistry.rs` (`valid_tooth_fdi`), pediatric measurements (`length`, `height`, `head_circumference`, `respiratory_rate`), perinatal profile (`gestational_age_weeks`, `gestational_age_days`, `birth_weight_g`), `specialty="pediatrics"` templates, and growth/LMS consumption.
  - `sync` (`src-tauri/src/components/sync/`): snapshot/delta/Outbox projections for account modules, measurements, and perinatal profile.
- **Local SQLite data & offline guarantees:**
  - Migrations `0018_account_specialty_modules.sql` and `0019_pediatric_measurements_and_perinatal.sql` store accepted account module flags, new measurements, and perinatal fields locally.
  - All local captures, edits, and module-scoped read-only historical views survive app restarts without network access; pending mutations queue in `sync_outbox` (`IMMEDIATE` transaction) and recover idempotently via `operationId`.
  - Deactivating a module hides active capture UI/shortcuts while preserving read-only historical views.
  - If `D32` (`SC-O06`) approves bundling verified SHA-256 WHO 2006/2007 LMS tables in the desktop binary, `T06` evaluates Z-scores and curves offline with the exact same algorithm as `nightingale-api` (otherwise growth curves remain online-only with explicit offline messaging).
- **Cloud owner & exclusions:**
  - `nightingale-api` owns shared PostgreSQL migrations, acceptance, permissions, and contract exports. Desktop has zero SQL access or PostgreSQL credentials.
  - Patient Hub, WhatsApp/messaging, and Vademecum (`src/features/vademecum/`) remain strictly isolated from clinical capture and automated dosing.

## Dependency Order

```text
Prerequisite: nightingale-api/P-20261211-01 C03 accepted & contract exported
  └──► T01 (Import official API contract bundle)
         ├──► T02 (Fix Rust valid_tooth_fdi 1..=5 in dentistry.rs + tests)
         └──► T03 (Account specialty modules: SQLite 0018, Rust, IPC, Settings UI, ClinicalRecordPage isolation)
                └──► C01 (Review contract import, FDI fix & per-account module isolation)
                       └──► T04 (SQLite 0019 + Rust clinical_records & sync for new measurements, perinatal & pediatrics templates)
                              └──► T05 (TypeScript clients & React capture UI for measurements, perinatal & pediatrics)
                                     └──► T06 (5 Growth views, weight_for_length cm X-axis fix, corrected age & optional SHA-256 offline LMS)
                                            └──► C02 (Review pediatric measurements, perinatal & 5 growth views)
                                                   └──► T07 (Fix 3 pre-existing UI test regressions)
                                                          └──► T08 (Full quality gate & component docs update)
                                                                 └──► C03 (Final Fase 1 desktop acceptance)
```

## Tasks and Checkpoints

- [x] **T01:** Import the complete official Fase 1 `nightingale-api` contract export following [docs/contracts/README.md](../../docs/contracts/README.md) (zero hand-edits to `docs/contracts/api-v1/`). *(Byte-for-byte copy verified; `contract_tests` 16/16 ok.)*
- [x] **T02:** Fix `valid_tooth_fdi` in `src-tauri/src/components/clinical_records/dentistry.rs` (restrict primary quadrants `5..=8` to teeth `1..=5`, matching API `_valid_fdi`) and add unit/regression tests in `dentistry_tests.rs`. *(`dentistry_tests` 5/5 ok.)*
- [x] **T03:** Implement per-account specialty module activation across Rust/SQLite/IPC/React (`0018_account_specialty_modules.sql`, `account` component `domain.rs`/`application.rs`/`adapters/`, `src/shared/api/account.ts`, Settings UI in `src/features/settings/`, and module-scoped visibility in `ClinicalRecordPage.tsx` preserving read-only historical views on deactivation). *(`platform::sqlite` 25/25 ok, `tests::components::account` 12/12 ok, `components::account` 22/22 ok, `clinical-record.test.mjs` 5/5 ok, `pnpm build` ok.)*

### C01 · Review contract import, FDI parity fix, and per-account module isolation
- [ ] Stop for user review of contract import, `valid_tooth_fdi` parity, and dentist-only vs. pediatrician-only vs. combined UI isolation.

- [ ] **T04:** Extend Rust/SQLite `clinical_records` + `sync` (`0019_pediatric_measurements_and_perinatal.sql`) for `length`, `height`, `head_circumference`, `respiratory_rate`, perinatal fields (`gestational_age_weeks`, `gestational_age_days`, `birth_weight_g`), and `specialty="pediatrics"`.
- [ ] **T05:** Update TypeScript clients and React clinical UI (`src/shared/api/clinical.ts`, `visit-helpers.ts`, `ClinicalMeasurementModals.tsx`, `ClinicalMeasurementsSection.tsx`, `ClinicalEditorPage.tsx`, `specialty-helpers.ts` adding `"pediatrics"` to `SPECIALTY_NAME_LABELS`).
- [ ] **T06:** Update `src/features/clinical/pediatric-helpers.ts` and `ClinicalGrowthPanel.tsx`: add `head_circumference_for_age` (5 growth tabs), fix `weight_for_length` X-axis to length (`cm`) instead of `"Edad (meses)"`, display `usesCorrectedAge` and `0.7 cm` transition indicators, and integrate verified SHA-256 offline LMS evaluation if approved in `D32`/`SC-O06`.

### C02 · Review pediatric measurements, perinatal profile, and 5 growth views
- [ ] Stop for user review of measurements, perinatal corrected age, and all 5 growth charts/tables (online + offline behavior).

- [ ] **T07:** Investigate and resolve the 3 pre-existing UI test regressions observed during Fase 0 (`clinical-product.test.mjs`, `navigation.test.mjs` `.modal::backdrop`, `settings-admin.test.mjs` `T41`).
- [ ] **T08:** Run full quality gate (`pnpm quality`, `cargo test --workspace --locked`, `node --test tests/ui/*.test.mjs`, `pnpm build:desktop`, `git diff --check`) and update `docs/technical/components/clinical-records.md` and `docs/technical/components/account.md`.

### C03 · Final Fase 1 Desktop Acceptance Review
- [ ] Deliver full verification evidence (Windows + any platform limits) for user acceptance before opening Fase 2 (Pediatrics) or Fase 3 (Dentistry).

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Local SQLite migrations drift from exported API schema | High | T01 imports the exact official API export before T03/T04; zero hand-edited JSON contracts. |
| Deactivating a module hides needed historical patient data | High | T03 enforces UI hiding of active capture only while preserving read-only historical views under clinical permissions. |
| MSVC linker / environment gaps block local `cargo test` in non-VS shells | Medium | Run T08 Rust checks from a VS Build Tools / MSVC-enabled environment and record exact platform evidence. |

## Open Questions

- Pending `D32` (`SC-O06`) confirmation: bundle verified SHA-256 WHO 2006/2007 LMS tables in the desktop binary for offline growth charts?
- Which implementation slice follows Fase 1: **Fase 2 (Pediatrics)** or **Fase 3 (Dentistry)**?
