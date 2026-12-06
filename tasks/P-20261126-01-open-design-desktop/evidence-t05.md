# T05 · Navigation checks

- The wide Windows build showed the active practice, native Titular role, Consulta / Agenda breadcrumb and all three primary routes.
- The narrow Crear menu loads the local catalog when opened. Nueva cita requires an active accepted service offering and an active professional. The native booking flow still governs booking and saving. Perfil links to the existing access, settings and help surfaces.
- The Windows debug build passed and all 102 UI tests passed. The native window resize control did not complete through the UI tool. Live narrow keyboard, role and patient Back checks remain open.
- Built a temporary 640 × 600 Windows test window with Tauri CLI --config. The repository configuration remained unchanged. The 800px build showed the wide sidebar. The 640px build showed the narrow dock and Perfil.
- Opened Crear and checked the Nuevo paciente route. Escape closed Crear and visibly restored its focus ring. Opened the patient directory from the dock, opened a synthetic record, and used Alt+Left to return to the directory.
- Perfil showed the native account name and Titular role, plus Configuración and Acceso routes. The current IPC exposes account display name and viewer role, without a signed-in person display name in that payload. The live test used the owner fixture. Assistant and inactive-account views still need verification.

- Completed T05 shell alignment (2026-12-06): extracted `src/app/navigation.ts` (`activeWorkArea`, `breadcrumbFor`, `identitySummary`, `initialsFor`, `avatarToneFor`), aligned `src/app/AppLayout.tsx` and `src/App.css` with Open Design (`Consulta / ...` breadcrumbs, parent work-area `aria-current="page"` across child routes, `.nav-separator`, `.app-identity` avatar + role/status line, `Perfil` avatar trigger, `Crear` circular badge, outside-click + Escape dismissal, and balanced 2-column dock when `Crear` is unavailable).
- Automated verification (2026-12-06): `node --test tests/ui/*.test.mjs` passed (108/108, including `tests/ui/navigation.test.mjs`) and `pnpm build` passed (`tsc && vite build`).
- Remaining for C02 live desktop review: interactive resize across `44rem`, live assistant/inactive-account session check, and Back navigation in the packaged Windows app.
- Alignment pass (2026-12-06): removed duplicate topbar `Ayuda` icon button (keeping `DESIGN-RULES.md` #17 and exact Open Design topbar), updated `src/App.css` to 4px `rem` type scale tokens (`--type-small`, `--type-base`, `--type-mid`, `--type-section`), `100dvh`, and sticky desktop sidebar.
