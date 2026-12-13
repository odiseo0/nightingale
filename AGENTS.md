# Nightingale Desktop — Domain Rules

- **Local-First & Boundaries:**
  - Rust owns domain use cases and SQLite persistence; React calls typed Tauri IPC commands and never touches SQL, cloud secrets, or `fetch()`.
  - Keep accepted remote state separate from local `sync_outbox` intentions (`appointment_status` != `sync_status`). Normal background sync is silent in UI.
  - Offline operations validate against local data; shared reservation/permission truth is confirmed by Nightingale API on sync.
  - Clinical content is gated by the 12 `ClinicalPermissions` and never leaked to administrative search, messaging, or public Hub.
  - No automated diagnoses, clinical decision support, or `billing` inside clinical modules (`Plan A/B/C` has zero prices/budgets).
- **Visual & UX Judgment:**
  - Light theme only; Montserrat (headings), Mulish (UI/body), Phosphor icons only; `tabular-nums` on numbers/dates; never rely on color alone for clinical meaning.
- **Unimplemented / Active Specs:**
  - [Specialty clinical modules](docs/specifications/specialty-clinical-modules.md) & [Dentistry plan](tasks/P-20261213-02-dentistry-module-desktop/plan.md).
  - [Contract bundle](docs/contracts/README.md).
- **Verification:** `pnpm build`, `pnpm test:ui`, and `cargo test --workspace --locked` (with MSVC `vcvars64.bat`).
