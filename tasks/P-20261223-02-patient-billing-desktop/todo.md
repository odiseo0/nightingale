# Checklist — `P-20261223-02-patient-billing-desktop`

Plan status: **Completed**
Reserved SQLite migrations: `0035`, `0036`, `0037`

## Tasks

- [x] `T01` (`Done`) Contracts sync (`docs/contracts/api-v1/`), 10 `APICode` billing variants, and `sync` remote models (`ServiceOfferPrice`, `BillingCharge`, `BillingPayment`).
- [x] `T02` (`Done`) Migration `0035`, `BillingPermissions` (`billing_read`, `billing_charges`, `billing_review`) in `identity` and `account`.
- [x] `T03` (`Done`) Migration `0036`, `service_offer_price` projection, IPC, and `ServicesPage.tsx`.
- [x] `T04` (`Done`) Migration `0037`, `billing` domain, repository, and offline draft use cases.
- [x] `T05` (`Done`) `BillingProjector`, online HTTPS adapter, 27 `billing_*` Tauri IPC commands, `src/shared/api/billing.ts`, and sync labels.
- [x] `T06` (`Done`) Rust billing tests (`billing.rs`, including Winsock `set_nonblocking(false)` fix in `LoopbackServer::serve`).
- [x] `T07` (`Done`) Settings `TeamBillingPermissionsSection.tsx` wired into `TeamClinicalSettingsPage.tsx`.
- [x] `T08` (`Done`) `/facturacion` lazy route, navigation item gated by `billingRead`, and `src/styles/billing.css`.
- [x] `T09` (`Done`) `ChargesTab`, detail drawer, direct payment, annulment, PDF receipt, and grant modals.
- [x] `T10` (`Done`) `ReviewsTab`, `ReviewDetailModal`, `RatesTab`, and `MetricsTab`.
- [x] `T11` (`Done`) Isolated billing section in `PatientRecordPage.tsx` and explicit `Crear cargo` button in `AppointmentDetail.tsx`.
- [x] `T12` (`Done`) Billing UI tests (`tests/ui/billing.test.mjs`), `docs/technical/components/billing.md`, and verification.
- [x] `T13` (`Done`) **Pasada de auditoría exhaustiva (`AUD-C4..C7`, `AUD-H7..H13`, `M1..M11`, `L1..L4`):**
  - Contratos/DTOs Rust + TS alineados 1:1 con OpenAPI (`ReviewItem` en `billing_reject_report`, `PaymentView.balance: Option<_>`, `EvidenceMetaView.{sizeBytes, uploadedAt}`, `ReferenceWarningView.{reportId, status, declaredPaidOn, declaredAmount}`, `ReviewOutcomeView` con campos verificados, `BillingMetricsView.from`, `#[serde(default)]`, `Debug` redactado en `GrantIssuedView`/`BinaryContent`).
  - `send_charge_op` desempaqueta `item.original()`; `ChargeActionRequest` soporta `operationId` opcional; `sync_now` tras pagos directos/anulaciones/aprobaciones/rechazos; validación de `actions` en `issue_grant`.
  - Borradores offline: `depends_on` encadenado, coalescencia por `charge_id`, `review_required` fuera de época, re-verificación de acceso dentro de la transacción, edición de borradores remotos con `patientId`, validación cruzada `amount`/`adjustReason`, `can_manage_prices` exige los 3 actions de precio.
  - UI/CSS/Navegación: `AppLayout.tsx` corrige móvil (`phone-sheet-item`) y lista de Ayuda (`<li>`); `billing.css` usa tokens reales (`--font-sans`, `--type-base`, `--type-mid`) y objetivos táctiles de 44px; `ChargeDetailDrawer` cancela cargas obsoletas (`reqRef`); `ReceiptPreviewModal` imprime desde `iframeRef`; `ReviewsTab` envía `status="all"`; paginación real en `ChargesTab`/`ReviewsTab`/`RatesTab`; `ChargesTab` oculta estados normales de sync (`DESIGN-RULES.md`) y permite editar borradores aceptados; `ChargeFormModal` resuelve precio con `initialProfessionalId`, resetea `manualPrice` y carga pacientes #101+ vía `getPatient`; `DirectPaymentModal` bloquea conversión VES→USD; `ReviewDetailModal` muestra errores de evidencia y valida `referenceLast4`/`verifiedPaidOn`; `BillingGrantModal` limpia `oneTimeSecret`; `MetricsTab` usa límites locales ISO y valida rango; `TeamBillingPermissionsSection` valida UUID y sincroniza `membershipVersion`; `ServicesPage` indexa ofertas por `${professionalId}:${serviceId}`; `sync/presentation.ts` enruta `service_offer_price`/`service_price` a `/configuracion/servicios`.
  - Pruebas endurecidas: `billing.rs` (fixture real `ReviewItem`, `list_payments`, `get_report`, `Duplicate`, 10 `APICode`, `depends_on`, coalescencia, `Debug` redactado), `contract_tests.rs` (schemas OpenAPI + 7 acciones batch), `sqlite::tests::billing_migrations_upgrade_from_34_preserving_rows_and_null_perms`, `account_commands_have_specific_permissions_and_registration`, `tests/ui/billing.test.mjs` (runtime helpers + CSS tokens + `AppLayout` + scan completo de `clinical`/`search`).

- [x] `T14` (`Done`) **Remediación completa de auditoría Desktop (`C1`–`C4`, `H1`–`H11`, `M1`–`M13`, `L1`–`L5`, `T1`–`T6`):**
  - Contratos sincronizados desde `nightingale-api` (`sourceSha256: 256b48a9a31b8390500321aef39c80660a884221d0301013162d532159534951`, `214 paths, 457 HTTP schemas`); pines actualizados en `sync/contract_tests.rs` y `vademecum/contract_tests.rs`; `core_persistence.rs` actualizado a `37` migraciones (`C1`, `H7`).
  - `APICode` ampliado con `GrantAnchorExpired`, `SubscriptionSuspended` y `RequestTooLarge` (`http.rs`); `from_api` movido de `billing/domain.rs` a `billing/adapters/online.rs::billing_error_from_api` con mapeo explícito de `503`/`AlreadyExists`/`RequestTooLarge` y `operation_id` adjunto en las 8 mutaciones online (`C4`, `H6`, `M13`, `L3`).
  - `services/adapters/intents.rs` (`H1`): `RemoveServiceOfferPrice` solo retira cuando `projected.is_none()` o `SqliteSyncControlStore.contains_group(c, s, &op_id, &op_id)` confirma el delta `Remove`.
  - Fronteras y endurecimiento Rust: trait `BillingRepository` en `billing/application.rs`, `SqliteBillingRepository` movido a `billing/adapters/outbound.rs` (con re-export en `repository.rs`); `record_draft_operation` fail-closed + `allows_offline` + consulta directa a `sync_outbox` sin filtro de `permission_epoch` (`DEPENDENCY_FAILED` vs cadena `depends_on` + `next_expected_version`); borradores `accepted` visibles offline hasta emitirse/cancelarse y editables sin `patientId`; `BillingProjector` no elimina `billing_charges_local` y sanitiza `storage_error`; `apply_confirmed_payment` actualiza vistas locales tras pagos directos/anulaciones; allowlist de `Content-Type` en descargas PDF/evidencia; `validate_iso_date` canónico, `validate_decimal` con ceros a la izquierda, RFC 3339/`status`/`from < until` en consultas online y `validate_uuid` en lecturas locales.
  - Frontend React/TS/CSS: `ApprovalResultView` no-nullable y `nextExpectedVersion`; `generateUuidV7()` e idempotencia estable por payload en las 6 UIs de mutación online; `convertVesToUsdExact()` con `BigInt` (`ROUND_HALF_UP`) bloqueando redondeos a `$0.00 USD`; `DirectPaymentModal` separa `useEffect` de reset y de tasas; `ChargeFormModal` usa `!isEditing`, casilla `changeAmount` en edición, `userTouchedManualRef`, `setResolving(false)` y búsqueda `q` de pacientes; `ChargesTab`/`ReviewsTab`/`RatesTab` con `reqRef`, retroceso de página vacía, nombres faltantes vía `getPatient`, `isOfflineConnectivityError` y borradores `UpdatePatientCharge` pendientes visibles; `ChargeDetailDrawer` con códigos completos, `<form>` de cancelación, limpieza al cerrar y detalle de tasa/referencia/anulación; `ReceiptPreviewModal` limpia Blob URL y protege `print()` con `try/catch`; `ReviewDetailModal` carga cargo/paciente/tasa, separa confirmación de rechazo (`rejectMode`) y añade descarga de evidencia; `BillingGrantModal` confirma revocación y avisa `issued.duplicate`; `MetricsTab` usa `account.timeZone`; `AppLayout`/`BillingPage` abren acceso a `billingRead || billingCharges || billingReview` con navegación por teclado (`Arrow*`/`Home`/`End` + foco real); `TeamBillingPermissionsSection` maneja `NO_CHANGES` y evita doble fetch; `ServicesPage` soporta ofertas multiprofesionales y `canManagePrices` independiente; `AppointmentDetail` exige cita aceptada antes de crear cargo; `billing.css` corrige Montserrat ≥16px, `min(100%, ...)`, `.billing-kv`, `.billing-secret-box` y `tabular-nums`.
  - Tests endurecidos: `LoopbackServer` lee `Content-Length` completo; nuevos tests en `billing.rs` para `H1`–`H5`, `C3`, `M1`–`M3`, `L4` y códigos `T10`; `tests/ui/billing.test.mjs` con pruebas de `generateUuidV7`, `convertVesToUsdExact`, `isOfflineConnectivityError`, etiquetas de historial, extremos decimales, aislamiento de `PatientsPage.tsx` y guardas de regresión; `tests/ui/ui-hardening.test.mjs` incluye tablas `.table-scroll` de billing.

- [x] `T15` (`Done`) **Remediación conjunta API ↔ Desktop ↔ Spec (`C2`, `C3`, `H1`, `H5`, `M1`, `M5`, `M6`, `L2`):**
  - Contratos actualizados desde `nightingale-api` (`214 paths, 458 HTTP schemas, 174 batch actions`, `sourceSha256: 8204ee0b8aab8792e8bb9b35d89bce980a4ec6561bd4526b6747685968b60b61`, paridad SHA-256 7/7); pines actualizados en `sync/contract_tests.rs` y `vademecum/contract_tests.rs`.
  - `H5` (sin migración `0038`): `RemoteProjector::after_snapshot` (no-op por defecto) reenviado por `DesktopProjector`, invocado por `sync/snapshot.rs` tras `save_cursor`, e implementado en `ServicesProjector` para retirar filas `service_offer_price_local` aceptadas tras limpiar `sync_inbox`.
  - Rust `billing`: `source_amount` en `ChargePaymentEntry` y `PaymentView`, `patient_id`/`updated_at` en `PaymentView`, campos enriquecidos en `ApprovalResultView` (`charge_id`, `patient_id`, `paid_on`, `registered_by`, `updated_at`, `version`); `require_read_or_charges` y `require_read_or_review` en `application.rs`; `apply_confirmed_payment` (sin exigir cargo local previo), `apply_confirmed_approval`, y `discard_local_draft` (rechaza borradores pendientes con `VALIDATION_ERROR` y conserva `sync_outbox`); comando IPC `billing_discard_local_draft` registrado en `build.rs`, `lib.rs` y `capabilities/default.json` (**28 comandos `billing_*`**).
  - UI React/CSS: `ChargeFormModal` usa `catalog.offers` (`C2`); `ServicesPage` muestra tabla de solo lectura de ofertas activas cuando `!canManage && visibleOffers.length > 0` con acción `Precio sede` para `canManagePrices` (`C2`/`L2`); `ChargesTab` protege `access.billingRead`, añade `Emitir` y `Descartar`, oculta borradores `accepted` online con `billingRead` (`M5`) y filtra por estado/moneda; `BillingPage` habilita `Tasas BCV` para `billingRead || billingReview` (`C3`); `ChargeDetailDrawer` limpia `issueOpRef`/`cancelOpRef` ante fallos terminales, muestra `Original: Bs. <sourceAmount>` y habilita `Enlaces de pago` con `billingRead || billingReview`; `DirectPaymentModal` solo consulta tasas BCV al convertir `VES` sobre `USD`; `MetricsTab` espera `getAccountView()`, usa `account.timeZone`, rango semiabierto `[from, until + 1 día)` con convergencia DST en 2 pasadas (`M1`) y copy corregido para `annulments`; `docs/technical/components/billing.md` actualizado.
  - Tests de regresión: `billing.rs` (fixtures actualizados + `billing_audit_cross_repo_permissions_discard_and_local_writes` y `services_projector_after_snapshot_retires_accepted_offer_price_local`) y `tests/ui/billing.test.mjs`.

- [x] `T16` (`Done`) **Remediación conjunta pasada 3 (`R2-01`–`R2-26` alcance Desktop):**
  - `R2-02` + `R2-06`: `ApprovalResultView.{status, sourceAmount}`, actualización condicional `affected > 0`, `WHERE excluded.version >` estricto y reconciliación en centavos `i128` al insertar cargos `issued` en `BillingProjector`.
  - `R2-03` + `R2-05` + `R2-15`: `retire_accepted_local_draft`, propagación de atención y validación de cadena completa en `list_local_drafts`/`record_draft_operation`/`discard_local_draft`, y guardas IPC alineadas con `D27`.
  - `R2-07`: `ServicesProjector::after_snapshot` limitado a `RemoveServiceOfferPrice`; `was_resumed` en `SnapshotRecovery` y ejecución diferida en `coordinator.rs` tras catch-up (`SnapshotRecovery::install` marcado `#[cfg(test)]`, 0 warnings).
  - `R2-08`–`R2-10` + `R2-15` + `R2-19`–`R2-21` + `R2-24`: `ChargeFormModal`, `PatientRecordPage`, `BillingPage`, `ReviewsTab`, `ReviewDetailModal`, `ChargesTab`, `ChargeDetailDrawer`, `MetricsTab` (`civilMidnightUtc`), `DirectPaymentModal`, `ServicesPage`, `TeamBillingPermissionsSection`, `AnnulPaymentModal`, `billing.css` y `docs/technical/components/billing.md`.
  - `R2-17` + `R2-26`: contratos sincronizados (7/7 SHA-256 + pines `62083f5f92644379c10aefefa9d7306d096cde99ebe1f445c8969919bce44dbc`), regresiones en `billing.rs` (incl. `snapshot_install_defers_after_snapshot_when_resumed`) y `tests/ui/billing.test.mjs` (incl. DST de medianoche `America/Santiago` y `America/Havana`).

## Verification Notes (2026-12-23, post-joint audit remediation pass 3 `T16`)

- `pnpm build` (`tsc && vite build`): **exit 0**.
- `pnpm test:ui`: **245/245 passed, 0 failed** (`4374.9048ms`).
- `cargo test --workspace --locked` (MSVC BuildTools, **0 warnings**):
  - `nightingale_lib` unit tests: **615 passed, 0 failed, 9 ignored** (`85.93s`).
  - `nightingale` bin: **0 passed, 0 failed** (`0.00s`).
  - `tests/core_persistence.rs`: **5 passed, 0 failed** (`1.11s`).
  - Doc-tests `nightingale_lib`: **1 passed, 0 failed** (`0.49s`).
- Contratos sincronizados desde `nightingale-api` (`sourceSha256: 62083f5f92644379c10aefefa9d7306d096cde99ebe1f445c8969919bce44dbc`, paridad **7/7 SHA-256**).

## Checkpoints

- [x] `C01` Contracts, permissions, and offer prices done.
- [x] `C02` Rust `billing` component and tests green.
- [x] `C03` React UI and integrations complete.
- [x] `C04` Desktop build (`pnpm build`), UI tests (`244/244`), full Rust workspace (`611` lib + `5` integration + `1` doc-test), API (`66/66` + `110/110`), and contract parity (`7/7`) green.

## Verification Notes (2026-12-23, post-joint audit remediation `T15`)

- `pnpm build` (`tsc && vite build`, `task-2013`): **exit 0**.
- `pnpm test:ui` (`task-2013`): **244/244 passed** (`0` failed, `6216.8352ms`).
- `cargo test --workspace --locked` (`task-2087`):
  - `nightingale_lib` unit tests: **611 passed, 0 failed, 9 ignored** (`80.02s`).
  - `nightingale` bin: **0 passed, 0 failed** (`0.00s`).
  - `tests/core_persistence.rs`: **5 passed, 0 failed** (`1.06s`).
  - Doc-tests `nightingale_lib`: **1 passed, 0 failed** (`1.73s`).
- Contratos sincronizados desde `nightingale-api` (`sourceSha256: 8204ee0b8aab8792e8bb9b35d89bce980a4ec6561bd4526b6747685968b60b61`, paridad 7/7 SHA-256).

## Verification Notes (2026-12-23, post-audit Desktop full remediation `T14`)

- `pnpm build` (`tsc && vite build`): **exit 0** (`5.15s`).
- `pnpm test:ui`: **243/243 passed** (`0` failed, `2.62s`).
- `cargo test --workspace --locked`:
  - `nightingale_lib` unit tests: **606 passed, 0 failed, 9 ignored** (`73.39s`).
  - `tests/core_persistence.rs`: **5 passed, 0 failed** (`2.57s`).
  - Doc-tests `nightingale_lib`: **1 passed, 0 failed** (`0.64s`).
- Contratos sincronizados desde `nightingale-api` (`sourceSha256: 256b48a9a31b8390500321aef39c80660a884221d0301013162d532159534951`).
