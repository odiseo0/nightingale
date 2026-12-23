# Plan `P-20261223-02-patient-billing-desktop`

Status: **Completed**
Created: 2026-12-23
Mirror API plan: [P-20261223-02-patient-billing-audit-remediation-api](file:///c:/Users/Usuario/Documents/Github/nightingale-api/tasks/P-20261223-02-patient-billing-audit-remediation-api/plan.md)
Checklist: [todo.md](todo.md)

## Objective

Implement the Patient Billing (`billing`) module end-to-end in Nightingale Desktop (SQLite, Rust hexagonal component, sync projection, online HTTPS adapter, Tauri IPC, React UI, styling, tests, and technical documentation), consuming the real `nightingale-api` `api-v1` contract (`billing_read`, `billing_charges`, `billing_review`).

## Architecture Checks

- **Component owner & SQLite data:** `src-tauri/src/components/billing/` owns `billing_charges_view`, `billing_payments_view`, and `billing_charges_local` (draft intentions only per `D28`). `services` owns `service_offer_prices_view`/`service_offer_prices_local`. `identity` owns cached `billing_permissions` (`billing_read`, `billing_charges`, `billing_review`).
- **Offline capability:** Charge drafts (`CreatePatientCharge`, `UpdatePatientCharge`), `SetServicePrice`, `SetServiceOfferPrice`, and `RemoveServiceOfferPrice` work offline via `sync::application::record_operation` and persist across restarts in SQLite.
- **Online-only boundary (`D28`):** `IssuePatientCharge`, `CancelPatientCharge`, `SetMemberBillingPermissions`, price resolution, direct `staff_entry` payments, annulments, PDF receipts, review inbox/detail/evidence/approval/rejection, grants, BCV rates, and metrics require HTTPS connection to Nightingale API. Capture bytes, PDF bytes, and grant secrets never enter SQLite, sync, or logs.
- **Cloud owner:** Nightingale API owns shared acceptance, balances, evidence/receipt storage, grants, and database migrations. Desktop never accesses PostgreSQL directly.
- **Isolation & money invariants:** Zero automatic charges from appointments/encounters; strict clinical ↔ financial isolation (`Plan A/B/C` has zero prices); exact decimal strings (`USD` and `VES` never summed); annulment is an accounting void, never a refund (`D27`).

## Reserved Migrations

- `0035_identity_billing_access.sql` (`PRAGMA user_version = 35;`)
- `0036_service_offer_prices.sql` (`PRAGMA user_version = 36;`)
- `0037_billing.sql` (`PRAGMA user_version = 37;`)

## Tasks

| ID | Scope | Dependencies | Verification |
|---|---|---|---|
| `T01` | Copy exported `contracts/api-v1/`, add 10 billing `APICode` variants in `http.rs`, add `ServiceOfferPrice`/`BillingCharge`/`BillingPayment` in `sync`. | API `T08` | `contract_tests` |
| `T02` | Migration `0035`, `BillingPermissions` (`billing_read`, `billing_charges`, `billing_review`) in `identity` and `account` (`get`/`set`). | `T01` | Rust identity/account tests |
| `T03` | Migration `0036`, `service_offer_price` upsert/remove projection, offline IPC commands, and `ServicesPage.tsx` override UI. | `T01` | Rust services tests + UI |
| `T04` | Migration `0037`, `billing` domain, SQLite repository, and offline draft use cases. | `T02`, `T03` | Rust billing unit/SQLite tests |
| `T05` | `BillingProjector` registered in `DesktopProjector` + online HTTPS adapter (`APITransport`) + Tauri IPC + `src/shared/api/billing.ts` + sync presentation labels. | `T04` | Rust loopback & projector tests |
| `T06` | Comprehensive Rust tests (`src-tauri/src/tests/components/billing.rs`). | `T05` | `cargo test --workspace --locked` |
| `T07` | Settings `TeamBillingPermissionsSection.tsx` wired into `TeamClinicalSettingsPage.tsx`. | `T02` | `pnpm build` + `pnpm test:ui` |
| `T08` | `/facturacion` lazy route, navigation item gated by `billingRead`, modular `src/styles/billing.css`. | `T05` | `pnpm build` + `pnpm test:ui` |
| `T09` | `BillingPage` `ChargesTab`, `ChargeFormModal`, `ChargeDetailDrawer`, `DirectPaymentModal`, `AnnulPaymentModal`, `ReceiptPreviewModal`, `BillingGrantModal`. | `T08` | `pnpm build` + `pnpm test:ui` |
| `T10` | `ReviewsTab`, `ReviewDetailModal` (capture viewer, declared vs verified), `RatesTab`, `MetricsTab` (USD/VES separated). | `T08` | `pnpm build` + `pnpm test:ui` |
| `T11` | Isolated `Facturación` section in `PatientRecordPage.tsx` and explicit `Crear cargo` button in `AppointmentDetail.tsx`. | `T09` | `pnpm build` + `pnpm test:ui` |
| `T12` | Billing UI/isolation tests, `docs/technical/components/billing.md`, and Desktop verification. | `T06`–`T11` | `pnpm build` (exit 0), `pnpm test:ui` (`237/237`), targeted Rust billing/migration/contract tests (`12/12`) |
| `T13` | Exhaustive audit pass (`AUD-C4..C7`, `AUD-H7..H13`, `M1..M11`, `L1..L4`) across DTOs, drafts, UI/CSS, and tests. | `T12` | `pnpm build`, `pnpm test:ui`, Rust tests |
| `T14` | Full Desktop audit remediation (`C1`–`C4`, `H1`–`H11`, `M1`–`M13`, `L1`–`L5`, `T1`–`T6`), contracts sync, `BillingRepository` port, `RemoveServiceOfferPrice` delta gate. | `T13` | `pnpm build`, `pnpm test:ui` (`243/243`), `cargo test --workspace --locked` (`606+5+1`) |
| `T15` | Joint API ↔ Desktop ↔ Spec remediation (`C2`, `C3`, `H1`, `H5`, `M1`, `M5`, `M6`, `L2`), `after_snapshot`, `billing_discard_local_draft`. | `T14` | `pnpm build`, `pnpm test:ui` (`244/244`), `cargo test --workspace --locked` (`611+5+1`) |
| `T16` | Joint remediation pass 3 (`R2-02`, `R2-03`, `R2-05`–`R2-10`, `R2-15`, `R2-17`, `R2-19`–`R2-21`, `R2-24`, `R2-26`). | `T15` | `pnpm build`, `pnpm test:ui`, `cargo test --workspace --locked`, 7/7 SHA-256 parity |

## Checkpoints

- `C01`: `T01`–`T03` completed — contracts, permissions, and `service_offer_price` ready.
- `C02`: `T04`–`T06` completed — Rust `billing` component, projector, online adapter, and tests green.
- `C03`: `T07`–`T11` completed — React UI and integrations complete.
- `C04`: `T12` completed — build, UI tests, targeted Rust tests (`12/12`), and docs green. Earlier full `cargo test --workspace --locked` reported `579` passed / `18` failed (`7` schema/pin assertions fixed and re-verified green; `11` unrelated `clinical_records::*` failures from concurrent `P-20261223-01`).
