# T09 · Monthly agenda

- Created `src/features/appointments/MonthPage.tsx` and wired `Mes` into `src/features/appointments/AgendaPage.tsx` alongside `Día` and `Semana` (`record-tab` selector).
- Uses `monthGridDays` (35/42-cell grid across month and year boundaries) and `collectAllPages` over `listAppointments` (`shows: 500`) for complete paging, plus `windowsForDay` for `Cerrado` cells and `Ver N más` overflow links.
- Selecting any date opens `Día` on that exact civil date across month/year boundaries (`shiftMonth` clamps e.g. `2026-01-31` -> `2026-02-28`, `2028-01-31` -> `2028-02-29`).
- Automated verification (2026-12-06): `node --test tests/ui/*.test.mjs` (113/113 passed) and `pnpm build` passed.
