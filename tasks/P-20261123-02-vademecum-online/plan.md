# P-20261123-02-vademecum-online: Implement the online vademecum reader and IPC

**Status:** Approved (2026-11-24)
**Created:** 2026-11-23  
**Task list:** [todo.md](todo.md)  
**Contract:** Nightingale API `contractVersion=1`, model revision `api-v1.3`, cut 2026-11-22  
**Source:** `sourceHead=6bf5dbfc8de399670d8d7b59f4569bbd4e4094db`  
**Source fingerprint:** `sourceSha256=bb2e5556d2ff61c5d9e97cfdb157fae99eab9519bca96f59904dc6fccf5fe7dc`

## 1. Objective and completion contract

Implement the Venezuelan vademecum as an authenticated, online-only, read-only Rust component for authorized owners and assistants. This stage delivers typed HTTP reads, four specific Tauri commands, complete presentation-ready DTOs, a typed TypeScript IPC client, and real command-level verification.

**This stage contains no UX/UI work.** React screens, routes, navigation, prototypes, source-opening behavior, visual reviews, and accessibility reviews are deferred to a later plan.

The plan is complete only when:

1. All four GET routes and all 29 vademecum-related response models have exact typed consumers and regression fixtures.
2. Product/monograph search, filters, pagination, and direct details work through the four specific Rust/Tauri commands.
3. IPC DTOs preserve all catalog context, medical notice, sources, provenance, resolution, foreign-reference scope, review state, and complete monograph content needed by a later presentation plan.
4. Offline, 401, 403, 404, 422, 503, malformed responses, and unavailable releases map to distinct stable errors; unavailable content cannot be confused with a real empty result.
5. There is no vademecum table, migration, Outbox operation, snapshot/delta/SSE projection, persistent cache, patient association, or clinical side effect.
6. The command-level search → product → monograph journey and adverse cases pass against real development API/OIDC, and the user accepts the final checkpoint.

The later UI plan must still satisfy the visual part of V02. This plan does not claim that screens, visual presentation, or the entire desktop vademecum experience is complete.

## 2. Current state and relationship to Plan 1

- No vademecum consumer, component, migration, or sync projection exists in this checkout.
- The fixed bundle includes four vademecum routes and 29 related schemas. Its provenance includes accepted but uncommitted API work and is not a committed API release.
- `P-20261123-01-clinical-stage-3` is a separate draft. This plan does not amend, reopen, or depend on completing it.
- Vademecum does not belong to `clinical_records`, does not use the twelve clinical permissions, and does not participate in Clinical Stage 3 activation or migration `0013`.
- Both plans touch Tauri command/capability registration. They do not authorize parallel edits to those files; one integration owner must serialize composition changes and preserve both deliveries.

## 3. Scope

### Included

- A new Rust `vademecum` component owning typed online reads, response models, safe remote paths, and specific IPC commands.
- Common staff authorization using selected account, active membership/account/device, and the API opaque credential in OS secure storage.
- Product and monograph search, filtering, pagination, and direct detail at the Rust/IPC level.
- Complete typed DTOs for products, monographs, catalog context, sources, review, provenance, and resolution.
- Explicit online/offline/error behavior, session/account/revocation handling, and no-persistence proof.
- A typed `src/shared/api/vademecum.ts` client without React screens or navigation.
- Loopback and real development API/OIDC verification with fictional data.

### Explicitly excluded

- **All UX/UI work:** React feature pages, routes, navigation, design prototypes, UI tests, visual/product reviews, responsive/screen-reader reviews, and external-source opening behavior.
- Clinical Stage 3 implementation and its migration/activation; Plan 1 owns those.
- Any thirteenth clinical permission, `clinicalAnalytics`, patient selection, declared-medication creation, prescription, dose recommendation, interaction check, alert computation, adherence, diagnosis, or automated clinical decision.
- SQLite tables or migrations, Outbox, snapshots, delta, cursors, SSE, projections, operation receipts, or any offline/persistent cache of catalog responses.
- Product history, supplementary evidence, source administration, catalog editing/review workflow, write endpoints, or public/patient access.
- S07, S08, S09, S14, WhatsApp, n8n, general clinic/multi-site management, and operational analytics.
- External search over mechanism, posology, safety, or other monograph text beyond the contracted search fields.
- Production deployment, real patient data, production security accreditation, and claims of medical correctness or professional review beyond what the API returns.

Any contract discrepancy stops the affected task. Do not edit generated JSON or invent an endpoint, field, permission, cache, or clinical effect.

## 4. Sources and precedence

1. Generated `docs/contracts/api-v1/openapi.json` and `public-models.schema.json` for exact routes/models.
2. `docs/contracts/api-v1/manifest.json` and `capabilities.json` for provenance and confirmation that vademecum is not a batch action.
3. `docs/specifications/desktop-api-v1.3.md` §§5.4, 6, 12.1, 14, 16.6, and V01–V05.
4. Product architecture, identity/platform guides, and current Rust implementation.

The older `docs-for-desktop/` narrative is not authoritative. Before code, apply `$minimal-code` and `$docs-first-framework-code` where a framework or URL/HTTP/Tauri pattern needs verification. No new dependency is planned; the existing Reqwest, Serde, and Tauri IPC stack is sufficient.

## 5. Component architecture and ownership

| Owner | Responsibility | Hard boundary |
|---|---|---|
| `vademecum` Rust component | Typed response models, four remote reads, identifier/path construction, catalog errors, and specific IPC commands. | No persistence, clinical rules, patient input, generic HTTP wrapper, source administration, or UI. |
| `identity` / `devices` | Selected identity/account, device credential, fresh account access, revocation and account-switch context. | No new vademecum permission; no token in IPC, SQLite, logs, or external links. |
| `platform::http` | Existing bounded JSON transport, safe query encoding, correlation/error mapping, and URL-origin checks. | No redirects, unbounded responses, SQLite lock during HTTP, or arbitrary caller-provided base URL. |
| `src/shared/api/vademecum.ts` | Typed invocation of the four commands for a later presentation layer. | No remote fetch, credential, medical inference, persistent response cache, React page, or client-only authorization. |

Suggested physical shape, created only when behavior exists:

```text
src-tauri/src/components/vademecum/
  mod.rs
  domain.rs                 complete response models and stable local errors
  adapters/
    online.rs               four typed GET reads and path construction
    inbound.rs              session composition and specific IPC commands
src/shared/api/vademecum.ts
```

Do not add a shared-kernel entity, sync projector, repository, migration, React feature, or empty module tree.

## 6. Exact HTTP contract

`A` means `/v1/accounts/{account_id}`.

| Query | Contract |
|---|---|
| `GET A/vademecum/products` | Optional `q`, optional `monographId`, `page=1`, `shows=100`, maximum 500. Returns `VademecumProductPage`. |
| `GET A/vademecum/products/{registration_number}` | Exact textual registration within the active release, including registrations containing `/`. Returns `VademecumProductResponse`. |
| `GET A/vademecum/monographs` | Optional `q`, `page=1`, `shows=100`, maximum 500. Returns `VademecumMonographPage`. |
| `GET A/vademecum/monographs/{monograph_id}` | Exact textual monograph ID matching `^[a-z0-9]+(?:-[a-z0-9]+)*$`. Returns `VademecumMonographResponse`. |

Product search is limited to names, aliases, registration, active-ingredient text/canonical ingredient IDs, and ATC as supported by API. Monograph search is limited to names, aliases, ingredient/canonical IDs, and ATC as supported by API. The component must not claim full-text search across mechanism, posology, safety, or other document sections.

`monographId` uses the same lowercase slug pattern for product filtering and monograph links. Page starts at 1; page size is 1–500. Preserve server result order rather than inventing a local clinical or alphabetical priority. `items/total` drives explicit pagination.

### Safe identifiers and query construction

- Never concatenate an unescaped registration or monograph ID into a URL string.
- Build detail URLs using the installed Reqwest/URL path-segment API so `/`, `%`, `+`, `?`, `#`, spaces, Unicode, and dot-like content are encoded as data and cannot change origin/path semantics.
- Build list queries with the existing typed query encoder, including Unicode and reserved characters. Do not accept a caller-provided base URL.
- Validate direct monograph IDs locally with the contract pattern; preserve registration exactly while encoding it for transport.
- T02/T03 proves encoded requests and 404/422 behavior for `A/B`, `%`, `+`, `?`, `#`, whitespace, Unicode, `..`, empty values, invalid slugs, page 0, and page size 0/501.

## 7. Exact response-model and IPC content inventory

The consumer must cover all **29 schemas** with `additionalProperties: false` behavior where specified and exact required/nullable handling:

| Group | Models |
|---|---|
| Envelopes/context | `VademecumCatalogContext`, `VademecumProductPage`, `VademecumProductResponse`, `VademecumMonographPage`, `VademecumMonographResponse` |
| Product | `VademecumProduct`, `VademecumProductReference`, `VademecumReferenceSource` |
| Monograph summary/document | `VademecumMonographSummary`, `Monograph`, `MonographAtc`, `MonographReview` |
| Monograph sources/provenance | `MonographSource`, `MonographProvenance`, `MonographReferenceSpecialty`, `MonographTherapeuticGroup`, `MonographPharmacologicalSection` |
| Monograph clinical reference text | `MonographForm`, `MonographIndication`, `MonographAlert`, `MonographPosology`, `MonographSafety`, `MonographContraindication`, `MonographInteraction`, `MonographAdverseEffect` |
| Populations/pharmacology | `MonographSpecialPopulations`, `MonographPopulation`, `MonographPregnancyPopulation`, `MonographPharmacologicalProfile` |

Every response includes catalog context with required `schemaVersion`, `registryCutoffDate`, `medicalNotice`, and a 64-character lowercase `sourceSha256`. The monograph document itself has `schemaVersion=1.0.0`.

IPC DTOs must preserve all of this content without lossy flattening or arbitrary JSON:

- Product registration, name, active-ingredient text, approval/validity, representative/manufacturer, monograph/combination/canonical IDs, link status/resolution, and product-reference scope/match/sources.
- Monograph identity, aliases, ATC, therapeutic overview/group, mechanism, indications, alerts, complete posology, forms/reference specialties and countries, special populations and pregnancy trimesters, safety, interactions, adverse effects, pharmacological profile summary/details, sources, provenance, and review.
- Source IDs, titles, URLs, consulted/revised/updated dates, and nullable values exactly as returned. URLs remain data only in this stage; no source opener is implemented.

Enumerations must not be collapsed into “normal/approved” values:

- `ingredientLinkStatus`: `complete`, `unlinked`, `missing_ingredient`, `historical_complete`, `product_reference`, `inferred_complete`, `combination_only`, `historical_partial`, `inferred_partial`, `partial`.
- `ingredientResolution`: `source_text`, `historical_product_match`, `unresolved`, `product_name_inference`, `product_reference`.
- `MonographReview.status`: `pending_local_review`, `reviewed`.
- Alert severity: `informational`, `important`, `critical`.
- Indication type: `primary`, `secondary`, `off_label`.
- Adverse frequency: `very_common`, `common`, `uncommon`, `rare`, `very_rare`, `unknown`; type: `systemic`, `localized`, `unspecified`.
- Interaction type: `drug`, `food`, `laboratory`, `other`.
- Population status: `contraindicated`, `not_recommended`, `assess_risk_benefit`, `dose_adjustment_required`, `no_adjustment`, `no_data`, `review_required`.
- Extraction method: `manual`, `source_section`, `source_summary`, `automated_table_extraction`.

Unknown enum values fail as controlled invalid responses rather than silently presenting an approved or clinically normal state. The DTO preserves `pending_local_review`, inferred/partial/unlinked resolution, and foreign-reference scope without upgrading their meaning.

## 8. Authorization and online lifecycle

1. Read selected account and device credential through existing identity/device ports. Account, user, and device must match the selected context.
2. Hold the existing session gate against account switch/logout during context setup; never hold the SQLite mutex during HTTP.
3. Refresh `GET A/access` for online operations and persist the effective response through the existing access store. Require `AccessStatus::Active`; do not inspect clinical permission levels or infer access from `owner`/`assistant`.
4. API remains the authority on every request. Local checks only avoid unnecessary calls and produce safe errors; they never replace server authorization.
5. On 401/403, apply existing cached-access denial behavior. Account switch, logout, revocation, or inactive status prevents subsequent reads and requires a new authorized query.
6. The component is stateless between commands. No response enters SQLite, local/session storage, a global entity store, service worker, persistent diagnostics, or any cache.
7. Offline/refresh failure returns a stable unavailable error. No stale response or fabricated empty result is returned as current content.

The token stays in OS secure storage. Logs and errors may retain stable codes and correlation IDs but never remote message/details, response bodies, source URLs, search text, or bearer tokens.

## 9. IPC contract

Use four specific commands:

- `vademecum_list_products`
- `vademecum_get_product`
- `vademecum_list_monographs`
- `vademecum_get_monograph`

Inputs are camelCase with `deny_unknown_fields`; account/actor/device come only from Rust session context. Responses use complete typed DTOs rather than arbitrary JSON. Register every command in `lib.rs`, `build.rs`, and `capabilities/default.json` with a specific permission.

The TypeScript client exposes only these typed calls. It contains no React page, route, navigation, source opener, response store, or patient/medication operation.

## 10. Execution order and checkpoints

Work is sequential with one integration owner and explicit user review at every checkpoint. No parallel work with Plan 1 is authorized for shared registration files.

| Checkpoint | Tasks | Outcome and gate |
|---|---|---|
| C01 · Contract baseline | T01–T02 | Exact models/routes, safe identifiers, scope, and no-persistence/no-UI boundaries accepted |
| C02 · Online reader and IPC | T03–T05 | Typed Rust component, current staff authorization, errors, complete DTOs, and four permitted commands pass loopback tests |
| C03 · Resilience and evidence | T06–T08 | Concurrent/session behavior, complete IPC content/no-side-effect matrix, documentation, and synthetic quality pass |
| C04 · Real integration and closure | T09–T10 | Real command-level API/OIDC journey and adverse cases, final quality, and user acceptance pass |

A failed required check leaves its checkpoint open. No ignored or unavailable real test counts as evidence.

## 11. Acceptance traceability

| Criterion | Covering tasks and limit |
|---|---|
| V01 routes/models/access/search/filter/order/pagination | T02–T05, T09; complete at the Rust/IPC level |
| V02 context/medical notice/sources/provenance/review/resolution | T02–T03, T05, T07, T09; complete DTO preservation only, visual presentation deferred |
| V03 404/422/503/offline distinctions | T02, T04, T06, T09–T10; stable errors only, visual states deferred |
| V04 no persistence or clinical side effects | T01–T06, T09–T10 |
| V05 real search → product → monograph | T09–T10 through real commands, without a UI claim |

Standard checks at relevant checkpoints:

```sh
cargo test --workspace --locked
pnpm quality
pnpm build:desktop
git diff --check
```

Contract fixtures verify all four paths, all 29 models, required/nullable fields, enums, exact request encoding, and the manifest/source fingerprints. Loopback and IPC tests cover all HTTP outcomes, malformed responses, complete DTO content, and no-cache behavior. No UI test or visual review belongs to this plan.

Real development verification requires the matching vademecum-capable API/OIDC environment and an active catalog release. If no active release exists, 503 behavior can be verified but V05 cannot pass and the plan remains open.

## 12. Main files and integration hotspots

Likely areas, subject to tracing and minimal-code review:

- New `src-tauri/src/components/vademecum/` and tests.
- `src-tauri/src/components/mod.rs`, `identity/`, `devices/`, `platform/http.rs`.
- `src-tauri/src/lib.rs`, `src-tauri/build.rs`, `src-tauri/capabilities/default.json`.
- New `src/shared/api/vademecum.ts` only; no `src/features/`, `src/App.tsx`, or `src/app/AppLayout.tsx` changes.
- `src-tauri/src/tests/components/vademecum/`, current development/component guides, and evidence under this plan folder.

No migration file, sync projector, design prototype, or UI test file is added.

## 13. Risks and controls

| Risk | Control |
|---|---|
| Registration containing `/` changes route semantics | Encoded path-segment construction with adversarial fixtures |
| 503/unavailable release appears as zero products | Separate stable release/network errors from real empty DTO results |
| Pending/inferred/foreign content loses its meaning | Preserve review/resolution/scope/provenance enums and full catalog context in DTOs |
| Offline response becomes an unapproved cache | Stateless commands, no response storage, and unavailable errors instead of stale content |
| Clinical side effect from medical text | Read-only models/commands and negative tests proving no medication/Outbox/sync/patient effect |
| Plan 1 and Plan 2 registration conflicts | Sequential integration owner and no parallel edits to shared command/capability files |
| Real environment lacks active catalog | Record V05 as open; never replace the real command journey with loopback success |

## 14. Final handoff requirements

The final handoff lists the four implemented routes and commands, supported search/filter behavior, complete DTO coverage, authorization and error handling, no-persistence evidence, and real versus synthetic results. It explicitly defers all presentation and visual V02 acceptance to a later UI plan. Update current development/component documentation to match actual delivered behavior without editing historical plans or the fixed API bundle.
