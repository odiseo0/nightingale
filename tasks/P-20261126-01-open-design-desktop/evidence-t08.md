# T08 · Weekly agenda

- Updated `src/features/appointments/WeekPage.tsx` reusing `src/features/appointments/week-layout.ts` (`assignColumns`, `eventBox`, `visibleMinuteRange`, `WEEK_HOUR_HEIGHT`) and `schedule-view.ts`.
- Wide layout (`> 44rem`): 96 px/hour sticky grid, closed/out-of-hours bands, active block bands, bookable free slots, and non-overlapping column distribution for concurrent visits with full `aria-label` and `title` details.
- Narrow layout (`<= 44rem`): 7-day `.phone-week-days` selector strip with visit counts and `DailyTimeline` for the selected day.
- Automated verification (2026-12-06): `node --test tests/ui/*.test.mjs` (113/113 passed, including `week-layout.test.mjs` and `agenda-presentation.test.mjs`) and `pnpm build` passed.
