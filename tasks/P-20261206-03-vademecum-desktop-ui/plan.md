# Vademecum Desktop UI (`P-20261206-03-vademecum-desktop-ui`)

- **Status:** Completed
- **Owner:** Desktop UI
- **Scope:** Online-only, read-only Venezuelan Vademecum UI consuming the 4 IPC wrappers in `src/shared/api/vademecum.ts` (`listVademecumProducts`, `getVademecumProduct`, `listVademecumMonographs`, `getVademecumMonograph`).

## Architecture & Product Checks

- **Native use case & component owner:** Desktop React UI under `src/features/vademecum/` and routing/navigation in `src/App.tsx`, `src/app/navigation.ts`, `src/app/AppLayout.tsx`.
- **Local data & offline path:** Zero SQLite, zero Outbox, zero `localStorage`/`sessionStorage`, zero snapshots/delta/SSE. Component state only; URL search params only for user query, active tab, and page. Clear offline/network/session error state with retry.
- **Sync contract & cloud exception:** Authenticated online-only read-only IPC to Nightingale API `A/vademecum` GET routes. Accessible to both owners and assistants with an active session; never gated on clinical permissions or role.
- **Design & UX standards:** `DESIGN.md`, `DESIGN-RULES.md` (light-mode palette, no `#FFFFFF`, Montserrat headings, Mulish body & `tabular-nums`, Phosphor Icons Regular, `60ch` prose), Modern Web Guidance (`tabs`, `scrollspy` with HashRouter-safe scroll/focus, `@container` `responsive-table`, native `<details>` `accordion`), Laws of UX (Hick's, Jakob's, Miller's, Fitts's, Gestalt proximity/region).
- **Clinical & provenance guardrails:** Zero clinical actions (no patient link, no "Prescribir", no "Agregar a medicación", no dose calculators, no patient interaction alerts). Preserve server order, `catalog.medicalNotice`, `catalog.registryCutoffDate`, `schemaVersion`, `sourceSha256`, `sources` (exact dates, selectable URLs), `provenance`, `review` (`pending_local_review` explicitly flagged), `ingredientLinkStatus`/`ingredientResolution`, and foreign `referenceSpecialties.country`.

## Tasks

- **T01:** `src/features/vademecum/vademecum-helpers.ts` — Exhaustive Spanish `Record<Enum, ...>` metadata maps for all 11 enums in `src/shared/api/vademecum.ts`, `formatVademecumDate`, `formatVademecumError`, `productDetailUrl`, `monographDetailUrl`.
- **T02:** `src/app/navigation.ts`, `src/app/AppLayout.tsx`, `src/App.tsx` — Add `Vademecum` sidebar nav, breadcrumbs, Help modal entry, and `/vademecum`, `/vademecum/monografia/:monographId`, `/vademecum/producto` routes.
- **T03:** `src/features/vademecum/VademecumCatalogBanner.tsx` & `src/features/vademecum/VademecumPage.tsx` — Catalog context/medical notice, error card, monographs/products tabs, `<search>` form preserving server order, responsive products table, server pagination.
- **T04:** `src/features/vademecum/VademecumSafetyPanel.tsx` & `src/features/vademecum/VademecumMonographPage.tsx` — 4 safety tabs + type/frequency/critical filters; sticky scrollspy TOC with HashRouter-safe click scroll/focus; all 11 `vademecum.es` clinical sections; pharmacological `<details>` accordion + toggle-all; linked Venezuelan products; sources/provenance audit.
- **T05:** `src/features/vademecum/VademecumProductPage.tsx` & `src/App.css` — Venezuelan registry metadata, `ingredientLinkStatus`/`ingredientResolution`, monograph links, `productReference`, and light-mode Vademecum CSS (`scroll-target-group: auto`, `@container` responsive table, tabs, accordion, `60ch` prose).
- **T06:** Update `docs/technical/components/vademecum.md` and run `pnpm quality`, `pnpm build:desktop`, and `git diff --check`.
