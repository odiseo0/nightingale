# T01: Scope, provenance, and component boundaries

Date: 2026-11-24. Status: complete; presented for C01 review. Plan approved by the user on 2026-11-24 before starting T01. No product code changed; planning evidence only.

## Fixed contract provenance

Recorded from `docs/contracts/api-v1/manifest.json`:

- `contractVersion=1`, `modelRevision=api-v1.3`, cut 2026-11-22.
- `sourceHead=6bf5dbfc8de399670d8d7b59f4569bbd4e4094db` (accepted but uncommitted API work; not a committed API release).
- `sourceSha256=bb2e5556d2ff61c5d9e97cfdb157fae99eab9519bca96f59904dc6fccf5fe7dc`.
- `capabilities.json` contains no vademecum entry: vademecum is not a batch action and has no sync projection.

## Routes and parameters (verified in generated `openapi.json`)

Exactly four GET routes exist under `A = /v1/accounts/{account_id}`:

| Route | Parameters (from OpenAPI) |
|---|---|
| `GET A/vademecum/products` | `q` (optional), `monographId` (optional), `page` (default 1, minimum 1), `shows` (default 100, minimum 1, maximum 500). |
| `GET A/vademecum/products/{registration_number}` | Free-text path parameter; admits registrations containing `/` per contract narrative. |
| `GET A/vademecum/monographs` | `q` (optional), `page` (default 1, minimum 1), `shows` (default 100, minimum 1, maximum 500). |
| `GET A/vademecum/monographs/{monograph_id}` | Free-text path parameter; monograph IDs use the slug pattern `^[a-z0-9]+(?:-[a-z0-9]+)*$` (present verbatim in the bundle). |

Declared response codes on the list route: `200`, `401`, `403`, `404`, `422`, `503` — matching the plan's error inventory (503 for no active release, not an empty page).

## Response models (verified in `public-models.schema.json`)

All 29 schemas from plan §7 exist with matching names: 9 `Vademecum*` envelopes/context/product models and 20 `Monograph*` document models. No vademecum schema is missing and none is extra.

## Scope comparison with `desktop-api-v1.3.md`

Checked §5.4, §6.1, §12.1, §14, and §16.6 (V01–V05) against the plan:

- Online-only authenticated read for active owner and assistant; no clinical permission, no patient data, no public access — plan §3/§8 match.
- Every response carries `schemaVersion`, `registryCutoffDate`, `medicalNotice`, `sourceSha256`; sources, provenance, review, and link/resolution quality are preserved; pending content is not presented as approved — plan §7 matches.
- 404 after authorization, 503 for no active release (never an empty page), 422 for invalid parameters, explicit offline unavailability with no fabricated or stale content — plan §1/§8 match.
- No tables, Outbox, snapshot, delta, SSE, cursor, or local cache; consulting creates no declared medication, prescription, alert, or other clinical fact — plan §3 matches.
- V05 requires the search → product → monograph journey against real development API/OIDC; loopback does not substitute — plan §10/T09–T10 match.

## Independence and exclusions confirmed

- No vademecum implementation exists in this checkout: case-insensitive search over `src/` and `src-tauri/` returned zero matches. No duplicate vademecum plan exists under `tasks/`; `P-20261123-01-clinical-stage-3` is a separate draft this plan does not amend or depend on.
- Vademecum does not belong to `clinical_records`, uses none of the twelve clinical permissions, and adds no migration (todo header reserves none).
- Serialized registration hotspots with Plan 1: `src-tauri/src/lib.rs`, `src-tauri/build.rs`, `src-tauri/capabilities/default.json` — one integration owner, no parallel edits.
- Real completion requires a matching vademecum-capable development API/OIDC environment with an active catalog release; without it V05 stays open (plan §11, T09).
- This stage contains no UX/UI work; visual V02 acceptance is deferred to a later presentation plan.

## Component boundary (for C01 approval)

- New Rust `vademecum` component: typed response models, four typed GET reads with safe path/query construction, stable catalog errors, and four specific IPC commands (`vademecum_list_products`, `vademecum_get_product`, `vademecum_list_monographs`, `vademecum_get_monograph`).
- Reuses existing `identity`/`devices` session context and `platform::http` bounded transport; no generic HTTP wrapper, no caller-provided base URL, no new dependency (existing Reqwest/Serde/Tauri stack).
- New `src/shared/api/vademecum.ts` typed client only; no React page, route, navigation, source opener, or response store.

## Verification results

| Check | Result |
|---|---|
| Scope vs OpenAPI/models and spec V01–V05 | Match; no discrepancy found |
| Search for existing vademecum code or duplicate plan | None found |
| `git diff --check` | Clean (no whitespace errors; only pre-existing untracked user files in the tree, untouched) |
| Generated API artifacts edited | No |

## Skills applied

- `$minimal-code`: no code written in T01; confirmed no existing vademecum code to reuse and no new dependency is planned.
- `$docs-first-framework-code`: not yet applicable; it will gate the Reqwest URL path-segment encoding pattern in T02/T03 against the installed version's official documentation.
