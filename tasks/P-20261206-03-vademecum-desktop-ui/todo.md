# Checklist: Vademecum Desktop UI (`P-20261206-03-vademecum-desktop-ui`)

- [x] **T01:** Create `src/features/vademecum/vademecum-helpers.ts` with exhaustive Spanish metadata maps for all 11 enums, `formatVademecumDate`, `formatVademecumError`, `productDetailUrl`, and `monographDetailUrl`.
- [x] **T02:** Update `src/app/navigation.ts`, `src/app/AppLayout.tsx`, and `src/App.tsx` for Vademecum navigation, breadcrumbs, help entry, and routes.
- [x] **T03:** Create `src/features/vademecum/VademecumCatalogBanner.tsx` and `src/features/vademecum/VademecumPage.tsx`.
- [x] **T04:** Create `src/features/vademecum/VademecumSafetyPanel.tsx` and `src/features/vademecum/VademecumMonographPage.tsx`.
- [x] **T05:** Create `src/features/vademecum/VademecumProductPage.tsx` and add Vademecum styles to `src/App.css`.
- [x] **T06:** Update `docs/technical/components/vademecum.md` and verify `pnpm quality`, `pnpm build:desktop`, and `git diff --check`.
