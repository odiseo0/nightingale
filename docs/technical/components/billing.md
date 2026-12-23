# Patient Billing Component (`billing`)

## Overview

Desktop client implementation for Patient Billing (`D25`–`D28`), strictly aligned with `nightingale-api`'s exported `api-v1` contract (`214 paths, 458 HTTP schemas, 174 batch actions`).

## Permissions Model (3 Real Fields)

Cached locally in `identity_account_access.billing_permissions` (migration `0035_identity_billing_access.sql`):

- `billing_read`: read charges, payments, receipts, reports/evidence (read-only), grants, price resolution, exchange rates, metrics, and receive closed `billing` sync projections.
- `billing_charges`: create/update charge drafts (offline-capable), list local drafts (`billing_list_local_drafts`), resolve prices (`billing_resolve_price`), discard attention-required local drafts (`billing_discard_local_draft`), and issue/cancel charges (online-only).
- `billing_review`: direct `staff_entry` payments, payment annulments, report review inbox/detail/evidence/approval/rejection, grant issuance/revocation, daily exchange rate registration, and read-only access to charge detail, payments, receipts, grants, and exchange rates needed during review (`require_read_or_review`).

Practice owners (`role = owner`) implicitly hold all three grants; assistants start with `none` until explicitly granted by the owner in **Configuración → Equipo y permisos**.

## SQLite Storage

- `0035_identity_billing_access.sql`: adds nullable `billing_permissions` JSON column to `identity_account_access`.
- `0036_service_offer_prices.sql`: `service_offer_price_view` (accepted remote) and `service_offer_price_local` (pending overrides/removals).
- `0037_billing.sql`: `billing_charges_view`, `billing_payments_view`, and `billing_charges_local` (draft intentions only).
- **Never persisted in SQLite, sync, or logs:** payment capture bytes, PDF receipt bytes, and one-time grant secrets.

## Architecture & Ports

- `domain.rs`: domain views and DTOs (`ChargePaymentEntry` / `PaymentView` with `source_amount`, `patient_id`, `updated_at`; `ApprovalResultView` with `charge_id`, `patient_id`, `source_amount`, `status`, `paid_on`, `registered_by`, `updated_at`, `version`; `LocalChargeDraftView`; `APICode` mapping across all 13 billing API error codes).
- `application.rs`: permission guards (`require_read`, `require_charges`, `require_review`, `require_read_or_charges`, `require_read_or_review`) and domain use cases.
- `adapters/outbound.rs`: `BillingRepository` trait + SQLite implementation (`apply_confirmed_payment` / `apply_confirmed_approval` guarded by `affected > 0` and real `approval.status`, `retire_accepted_local_draft`, multi-row draft chain propagation and safe `discard_local_draft`, draft/view queries).
- `adapters/inbound.rs`: **28 `billing_*` Tauri IPC commands** registered in `build.rs`, `lib.rs`, and `capabilities/default.json` (including `billing_discard_local_draft`). `billing_issue_charge` and `billing_cancel_charge` call `retire_accepted_local_draft` immediately on acceptance and trigger `sync_now` only when `can_read_billing()` is true. `billing_register_direct_payment` and `billing_approve_report` write confirmed results locally immediately without depending on a no-op `sync_now`.

## Offline vs Online Boundary (`D28`)

- **Offline-capable (via `sync::application::record_operation`):** `CreatePatientCharge`, `UpdatePatientCharge`, `SetServicePrice`, `SetServiceOfferPrice`, `RemoveServiceOfferPrice`.
- **Online-only (via `APITransport`):** `IssuePatientCharge`, `CancelPatientCharge`, `SetMemberBillingPermissions`, price resolution, direct payments, annulments, PDF receipt downloads, review inbox/detail/evidence/approval/rejection, grant issue/list/revoke, BCV exchange rates, and metrics.

## Sync Projection

- `BillingProjector` (registered in `DesktopProjector`) projects `billing_charge` (strict `WHERE excluded.version >` to preserve equal-version local REST balances, plus exact `i128` cent reconciliation when an `issued` charge arrives after local active payments) and `billing_payment` (including `version` and `updated_at`). It does not delete `billing_charges_local` rows prematurely (draft attention states remain inspectable/discardable via `billing_discard_local_draft`, which never removes `sync_outbox` audit history).
- `ServicesProjector` implements `RemoteProjector::after_snapshot` strictly for accepted `RemoveServiceOfferPrice` rows (never `SetServiceOfferPrice`). Fresh snapshot installs invoke `after_snapshot` atomically inside `SnapshotRecovery::install`; resumed snapshots (`was_resumed`) defer `after_snapshot` in `SyncEngine::exchange` until `ChangeDownloader` finishes catch-up (`has_more == false`).
- Because HTTP billing mutations (payments, reviews, annulments) do not emit `change_log` deltas (`api-v1.md §16.2`), the UI refreshes from remote detail/list endpoints after mutations and persists confirmed direct payments/approvals locally right away.

## Domain Invariants

- No automatic charge generation from appointments or encounters (always explicit staff action).
- Strict clinical ↔ financial isolation (`Plan A/B/C` contains zero prices); non-binding patient price estimate (`PatientPriceEstimate`) is exposed only on appointment-anchored billing grant reads.
- Exact decimal string validation (no floating-point arithmetic); `USD` and `VES` are always shown separately and never summed together; verified `VES` payments on `USD` charges preserve `sourceAmount`.
- Payment annulment is an accounting void only, never a bank refund (`D27`).
