# T07 · Daily timeline

- Created `src/features/appointments/schedule-view.ts` and `src/features/appointments/DailyTimeline.tsx` and updated `src/features/appointments/AgendaPage.tsx` and `src/App.css` to render the Open Design daily timeline (`Día`) with real `listAppointments`, `listRules`, `listExceptions`, `listBlocks`, and `getBookingContext` data in the practice time zone.
- Enforced `DESIGN.md` / `DESIGN-RULES.md` silent normal sync: local pending/provisional states render cleanly without process badges or dashed borders; only items needing user intervention (`conflict`, `rejected`, `review_required`) show `"Revisar horario"` (`amber`).
- Applied 4px `rem` type scale tokens, `44px` narrow touch targets (`.agents/laws-of-ux/SKILL.md` Fitts's Law), and Open Design empty states (`filtered`, `closed`, `no_visits`).
- Automated verification (2026-12-06): `node --test tests/ui/*.test.mjs` (113/113 passed) and `pnpm build` passed.
